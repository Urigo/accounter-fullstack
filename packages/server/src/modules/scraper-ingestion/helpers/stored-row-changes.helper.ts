import type { ChangedField, ChangedTransaction } from '../../../__generated__/types.js';

/**
 * Finds what the bank changed in rows it sent before, for the uploads whose insert would otherwise
 * skip (`ON CONFLICT DO NOTHING`) or overwrite (`DO UPDATE`) them without saying so.
 *
 * A row is matched to the stored rows by `identity`: the columns that name the same bank record
 * from one scrape to the next. Every other column the upload sends is compared; a column the
 * upload leaves out (`undefined`) or that the table does not have is not.
 */
export interface StoredRowSpec {
  /** Table in `accounter_schema`. A constant: never built from input. */
  table: string;
  /** Snake-case columns that identify a bank record across scrapes. */
  identity: readonly string[];
  /** Snake-case columns not to compare (bookkeeping, or kept in another column too). */
  ignore?: readonly string[];
}

export interface StoredRowQuery {
  query: (text: string, params: unknown[]) => Promise<{ rows: Array<{ row: StoredRow }> }>;
}

type StoredRow = Record<string, unknown>;

const ALWAYS_IGNORED = new Set(['id', 'owner_id', 'created_at', 'updated_at']);
const SQL_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

export function camelToSnake(key: string): string {
  return key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
}

/** Incoming row with snake-case keys, so it lines up with the stored row's columns. */
export function toSnakeRow(row: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[camelToSnake(key)] = value;
  }
  return out;
}

/** The value as the report shows it; null for missing and blank. */
export function displayValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'object') return JSON.stringify(value);
  const text = String(value).trim();
  return text === '' ? null : text;
}

const NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;
const DATE_START = /^\d{4}-\d{2}-\d{2}/;

/** Whether a stored value and an incoming one say the same thing, across the types they come as. */
export function sameValue(stored: unknown, incoming: unknown): boolean {
  const a = displayValue(stored);
  const b = displayValue(incoming);
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (NUMBER.test(a) && NUMBER.test(b)) return Number(a) === Number(b);
  if (DATE_START.test(a) && DATE_START.test(b)) {
    // A DATE column against a timestamp: only the calendar day is stored.
    if (a.length === 10 || b.length === 10) return a.slice(0, 10) === b.slice(0, 10);
    return Date.parse(a) === Date.parse(b);
  }
  return false;
}

export function diffStoredRow(
  stored: StoredRow,
  incoming: Record<string, unknown>,
  spec: StoredRowSpec,
): ChangedField[] {
  const ignored = new Set([...ALWAYS_IGNORED, ...spec.identity, ...(spec.ignore ?? [])]);
  const changed: ChangedField[] = [];
  for (const [column, value] of Object.entries(incoming)) {
    if (value === undefined || ignored.has(column) || !(column in stored)) continue;
    if (!sameValue(stored[column], value)) {
      changed.push({
        field: column,
        oldValue: displayValue(stored[column]),
        newValue: displayValue(value),
      });
    }
  }
  return changed;
}

/** An identity value in one spelling: numbers by value, timestamps by their day. */
function identityPart(value: unknown): string | null {
  const text = displayValue(value);
  if (text === null) return null;
  if (NUMBER.test(text)) return String(Number(text));
  if (DATE_START.test(text) && text.length > 10) return text.slice(0, 10);
  return text;
}

function identityKey(row: Record<string, unknown>, identity: readonly string[]): string | null {
  const parts: string[] = [];
  for (const column of identity) {
    const part = identityPart(row[column]);
    if (part === null) return null;
    parts.push(part);
  }
  return JSON.stringify(parts);
}

/** Reads the stored rows the incoming ones may be restating. Run it before the insert. */
export async function fetchStoredRows(
  db: StoredRowQuery,
  spec: StoredRowSpec,
  incoming: ReadonlyArray<Record<string, unknown>>,
): Promise<StoredRow[]> {
  for (const name of [spec.table, ...spec.identity]) {
    if (!SQL_IDENTIFIER.test(name)) throw new Error(`Not a column or table name: ${name}`);
  }
  const values = spec.identity.map(column => [
    ...new Set(
      incoming
        .map(row => displayValue(row[column]))
        .filter((v): v is string => v !== null)
        // As sent, so a text column keeps its leading zeros; a DATE column takes the day.
        .map(v => (DATE_START.test(v) && v.length > 10 ? v.slice(0, 10) : v)),
    ),
  ]);
  if (values.some(v => v.length === 0)) return [];
  // Each identity column narrows by its own list (the column's index serves it); the exact
  // combination is matched in code.
  const where = spec.identity.map((column, i) => `t.${column} = ANY($${i + 1})`);
  const { rows } = await db.query(
    `SELECT to_jsonb(t) AS row FROM accounter_schema.${spec.table} t WHERE ${where.join(' AND ')}`,
    values,
  );
  return rows.map(r => r.row);
}

/**
 * The changes between the incoming rows and the stored rows read before the insert. A record the
 * upload carries twice, or that matches several stored rows none of which is unchanged, is
 * compared with the stored row closest to it.
 */
export function storedRowChanges(
  spec: StoredRowSpec,
  stored: readonly StoredRow[],
  incoming: ReadonlyArray<Record<string, unknown>>,
): ChangedTransaction[] {
  const storedByKey = new Map<string, StoredRow[]>();
  for (const row of stored) {
    const key = identityKey(row, spec.identity);
    if (key === null) continue;
    storedByKey.set(key, [...(storedByKey.get(key) ?? []), row]);
  }

  const reported = new Set<string>();
  const changes: ChangedTransaction[] = [];
  for (const row of incoming) {
    const key = identityKey(row, spec.identity);
    const candidates = key === null ? undefined : storedByKey.get(key);
    if (!candidates?.length) continue;
    let closest: { row: StoredRow; fields: ChangedField[] } | null = null;
    for (const candidate of candidates) {
      const fields = diffStoredRow(candidate, row, spec);
      if (!closest || fields.length < closest.fields.length) closest = { row: candidate, fields };
    }
    if (!closest || closest.fields.length === 0) continue;
    const id = String(closest.row.id);
    if (reported.has(id)) continue;
    reported.add(id);
    changes.push({ id, changedFields: closest.fields });
  }
  return changes;
}
