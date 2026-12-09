import { z } from 'zod';
import { ToolInputError } from '../errors/taxonomy.js';
import { listPaths } from './encode.js';

/**
 * A small reduce step that runs on a GraphQL result before the model sees it.
 *
 * GraphQL chooses which fields come back. It does not total, count or group, so an agent that
 * wants "balance per account and currency" has to pull every row into its context and add them up
 * there, which is slow, costly and where models are least reliable. With `reduce` the rows stay in
 * the adapter and only the answer is returned.
 *
 * It is deliberately not a query language: one list, optional conditions, optional grouping with
 * count / sum / avg / min / max, conditions on the groups, a sort and a limit. Anything it cannot
 * say is a sign the API should offer that query itself.
 */

const CONDITION_OPERATORS = [
  '=',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
  'in',
  'contains',
  'empty',
  'notEmpty',
] as const;

const conditionSchema = (field: string) =>
  z
    .object({
      field: z.string().min(1).describe(field),
      op: z
        .enum(CONDITION_OPERATORS)
        .describe(
          '"contains" ignores case. "empty" holds for null, "" and a list with nothing in it. On a path that goes through a list, a condition holds when it holds for any item.',
        ),
      value: z.unknown().optional().describe('Not used by empty / notEmpty. A list for "in".'),
    })
    .strict();

export const reduceInputSchema = z
  .object({
    from: z
      .string()
      .min(1)
      .describe(
        'Path of the list in the result, by response keys: "charges.nodes". A path that goes through a list covers all its rows: "charges.nodes.transactions" is every transaction of every charge. A list of plain values ("charges.nodes.tags.name") is rows with one column, "value". ' +
          'It works on the rows the query returned: when the list is one page of more, select pageInfo { hasNextPage } or totalCount next to it and the result says so.',
      ),
    where: z
      .array(conditionSchema('Path inside a row: "amount.raw".'))
      .max(10)
      .optional()
      .describe('Keep only rows for which every condition holds.'),
    groupBy: z
      .array(z.string().min(1))
      .max(5)
      .optional()
      .describe('Paths inside a row. One output row per distinct combination.'),
    sum: z
      .array(z.string().min(1))
      .max(10)
      .optional()
      .describe('Numeric paths to total. Empty when the path is null in every row.'),
    avg: z.array(z.string().min(1)).max(10).optional().describe('Numeric paths to average.'),
    min: z
      .array(z.string().min(1))
      .max(10)
      .optional()
      .describe('Paths whose smallest value to keep: a number, or a date or other text.'),
    max: z
      .array(z.string().min(1))
      .max(10)
      .optional()
      .describe('Paths whose largest value to keep: a number, or a date or other text.'),
    having: z
      .array(conditionSchema('An output column: "count", "sum(amount.raw)", a groupBy path.'))
      .max(10)
      .optional()
      .describe(
        'Keep only output rows (groups) for which every condition holds: [{"field": "count", "op": ">", "value": 1}] finds duplicates.',
      ),
    sort: z
      .array(z.string().min(1))
      .max(5)
      .optional()
      .describe(
        'Output columns to order by; prefix "-" for descending: ["-sum(amount.raw)"]. Columns are the groupBy paths, "count", and "sum(path)" / "avg(path)" / "min(path)" / "max(path)".',
      ),
    limit: z.number().int().min(1).max(1000).optional().describe('Keep the first N output rows.'),
  })
  .strict();

export type ReduceSpec = z.infer<typeof reduceInputSchema>;

export interface Reduced {
  rows: Array<Record<string, unknown>>;
  /** Rows of the list before `where`. */
  inputRows: number;
  /** Rows that passed `where`. */
  matchedRows: number;
  /** Output rows before `having` and `limit`. */
  outputRows: number;
  /** Output rows that passed `having`, before `limit`. */
  keptRows: number;
  /** Whether rows were combined (grouped or totalled) rather than only filtered and sorted. */
  aggregated: boolean;
}

export function reduceResult(data: unknown, spec: ReduceSpec): Reduced {
  const input = rowsAt(data, spec.from);
  if (input === null) {
    const available = listPaths(data);
    throw new ToolInputError(
      `reduce.from "${spec.from}" is not a list in the result. ` +
        (available.length
          ? `Lists in this result: ${available.join(', ')}.`
          : 'This result has no list.'),
    );
  }

  // A list of scalars is a list of rows with one column, `value`. It is that column in the
  // conditions, the grouping and the totals too, not only in the rows that come out.
  const matched = input
    .map(row =>
      typeof row === 'object' && row !== null && !Array.isArray(row)
        ? (row as Record<string, unknown>)
        : { value: row },
    )
    .filter(row =>
      (spec.where ?? []).every(condition => holds(valueAt(row, condition.field), condition)),
    );
  const aggregates = [
    ...(spec.sum ?? []).map(path => ({ kind: 'sum' as const, path })),
    ...(spec.avg ?? []).map(path => ({ kind: 'avg' as const, path })),
    ...(spec.min ?? []).map(path => ({ kind: 'min' as const, path })),
    ...(spec.max ?? []).map(path => ({ kind: 'max' as const, path })),
  ];
  const aggregated = !!spec.groupBy?.length || aggregates.length > 0;

  let rows: Array<Record<string, unknown>>;
  if (aggregated) {
    const groups = new Map<string, { key: unknown[]; rows: unknown[] }>();
    for (const row of matched) {
      const key = (spec.groupBy ?? []).map(path => groupValue(valueAt(row, path)));
      const id = JSON.stringify(key);
      let group = groups.get(id);
      if (!group) {
        group = { key, rows: [] };
        groups.set(id, group);
      }
      group.rows.push(row);
    }
    if (!spec.groupBy?.length && !groups.size) {
      // A total over no rows is still an answer: zero rows, zero sum.
      groups.set('[]', { key: [], rows: [] });
    }
    rows = [...groups.values()].map(group => {
      const out: Record<string, unknown> = {};
      for (const [index, path] of (spec.groupBy ?? []).entries()) {
        out[path] = group.key[index];
      }
      out['count'] = group.rows.length;
      for (const aggregate of aggregates) {
        out[`${aggregate.kind}(${aggregate.path})`] = fold(
          aggregate.kind,
          aggregate.path,
          group.rows,
        );
      }
      return out;
    });
  } else {
    rows = matched;
  }
  const outputRows = rows.length;

  if (spec.having?.length) {
    const known = new Set(rows.flatMap(row => Object.keys(row)));
    for (const { field } of spec.having) {
      if (rows.length && !known.has(field) && !rows.some(row => valueAt(row, field) != null)) {
        throw new ToolInputError(
          `reduce.having names "${field}", which is not a column of the output. ` +
            `Columns: ${[...known].join(', ')}.`,
        );
      }
    }
    rows = rows.filter(row =>
      spec.having!.every(condition => holds(columnValue(row, condition.field), condition)),
    );
  }
  const keptRows = rows.length;

  const sort = spec.sort ?? (aggregated ? (spec.groupBy ?? []) : []);
  if (sort.length) {
    const keys = sort.map(entry =>
      entry.startsWith('-')
        ? { column: entry.slice(1), direction: -1 }
        : { column: entry, direction: 1 },
    );
    const known = new Set(rows.flatMap(row => Object.keys(row)));
    for (const { column } of keys) {
      if (rows.length && !known.has(column) && !rows.some(row => valueAt(row, column) != null)) {
        throw new ToolInputError(
          `reduce.sort names "${column}", which is not a column of the output. ` +
            `Columns: ${[...known].join(', ')}.`,
        );
      }
    }
    rows = [...rows].sort((a, b) => {
      for (const { column, direction } of keys) {
        const order = compare(columnValue(a, column), columnValue(b, column));
        if (order !== 0) {
          return order * direction;
        }
      }
      return 0;
    });
  }
  if (spec.limit) {
    rows = rows.slice(0, spec.limit);
  }
  return {
    rows,
    inputRows: input.length,
    matchedRows: matched.length,
    outputRows,
    keptRows,
    aggregated,
  };
}

/** A sentence that says what the reduced rows are, to head the result with. */
export function describeReduction(spec: ReduceSpec, reduced: Reduced): string {
  const parts = [`${spec.from}: ${reduced.inputRows} rows`];
  if (spec.where?.length) {
    parts.push(`${reduced.matchedRows} match the conditions`);
  }
  if (reduced.aggregated) {
    parts.push(
      spec.groupBy?.length ? `grouped by ${spec.groupBy.join(', ')}` : 'totalled into one row',
    );
  }
  if (spec.having?.length) {
    const unit = reduced.aggregated ? 'groups' : 'rows';
    parts.push(`${reduced.keptRows} of ${reduced.outputRows} ${unit} pass "having"`);
  }
  if (spec.limit && reduced.keptRows > reduced.rows.length) {
    parts.push(`first ${spec.limit} shown`);
  }
  return `${parts.join('; ')}.`;
}

/**
 * What is left of the result once the reduced list is taken out of it: the counts, the page info
 * and the other lists the query selected next to it. Null when nothing is.
 */
export function restOf(data: unknown, from: string): Record<string, unknown> | null {
  const keys = from.split('.');
  const step = (value: unknown, depth: number): unknown => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return value;
    }
    const key = keys[depth]!;
    const out: Record<string, unknown> = {};
    for (const [name, child] of Object.entries(value)) {
      if (name !== key) {
        out[name] = child;
      } else if (depth < keys.length - 1 && !Array.isArray(child) && child !== null) {
        const rest = step(child, depth + 1);
        if (typeof rest !== 'object' || rest === null || Object.keys(rest).length) {
          out[name] = rest;
        }
      }
      // The list itself, or the first list on the way to it, is what was reduced: left out.
    }
    return out;
  };
  const rest = step(data, 0) as Record<string, unknown>;
  return rest && typeof rest === 'object' && Object.keys(rest).length ? rest : null;
}

/**
 * A warning for a reduce over a list that is one page of more. A total over a page reads like a
 * total over everything, and nothing in the reduced rows says otherwise.
 *
 * It can only tell when the query selected `pageInfo { hasNextPage }` or `totalCount` next to the
 * list. Every list on the way to `from` is checked, in every row: half of the charges means half
 * of their transactions too.
 */
export function partialListNote(data: unknown, from: string): string | null {
  const keys = from.split('.');
  const partial: Array<{ path: string; held: number; total: number | null }> = [];
  const walk = (value: unknown, depth: number) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return;
    }
    const record = value as Record<string, unknown>;
    const child = record[keys[depth]!];
    if (Array.isArray(child)) {
      const pageInfo = record['pageInfo'] as { hasNextPage?: unknown } | null | undefined;
      const total = typeof record['totalCount'] === 'number' ? record['totalCount'] : null;
      if (pageInfo?.hasNextPage === true || (total !== null && total > child.length)) {
        partial.push({ path: keys.slice(0, depth + 1).join('.'), held: child.length, total });
      }
      if (depth < keys.length - 1) {
        for (const item of child) {
          walk(item, depth + 1);
        }
      }
    } else if (depth < keys.length - 1) {
      walk(child, depth + 1);
    }
  };
  walk(data, 0);
  if (!partial.length) {
    return null;
  }
  const held = partial.reduce((sum, entry) => sum + entry.held, 0);
  const known = partial.every(entry => entry.total !== null);
  const total = partial.reduce((sum, entry) => sum + (entry.total ?? 0), 0);
  const rows = known ? `${held} of ${total} rows` : `${held} rows`;
  const what =
    partial.length === 1
      ? `${partial[0]!.path} holds ${rows}, one page of more, so every count and total below covers only that page.`
      : `${partial.length} of the lists at ${partial[0]!.path} are one page of more (${rows} read), so the counts and totals below are short.`;
  return `INCOMPLETE: ${what} Ask for all of the rows (a larger "first") or go on from the cursor before you report a total.`;
}

/** The rows a path leads to, stepping through lists on the way; null when it is not a list. */
function rowsAt(data: unknown, path: string): unknown[] | null {
  let current: unknown[] = [data];
  let sawList = false;
  for (const key of path.split('.')) {
    const next: unknown[] = [];
    for (const value of current) {
      if (typeof value !== 'object' || value === null) {
        continue;
      }
      const child = (value as Record<string, unknown>)[key];
      if (Array.isArray(child)) {
        sawList = true;
        next.push(...child);
      } else if (child !== undefined && child !== null) {
        next.push(child);
      }
    }
    current = next;
  }
  return sawList ? current : null;
}

/** The value at a path inside a row. A list on the way gives the list of values. */
function valueAt(row: unknown, path: string): unknown {
  let current: unknown = row;
  for (const key of path.split('.')) {
    if (Array.isArray(current)) {
      current = current.map(item =>
        typeof item === 'object' && item !== null
          ? (item as Record<string, unknown>)[key]
          : undefined,
      );
    } else if (typeof current === 'object' && current !== null) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  return current;
}

/** An output column can itself contain dots (`sum(amount.raw)`), so it is looked up whole first. */
function columnValue(row: Record<string, unknown>, column: string): unknown {
  return column in row ? row[column] : valueAt(row, column);
}

function groupValue(value: unknown): unknown {
  if (value === undefined) {
    return null;
  }
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
}

/** The numbers at a path, and how many rows held a null (or nothing) where a number would be. */
function numbersAt(
  rows: unknown[],
  path: string,
  verb: string,
): { numbers: number[]; blanks: number } {
  const numbers: number[] = [];
  let blanks = 0;
  for (const row of rows) {
    const value = valueAt(row, path);
    for (const item of Array.isArray(value) ? value.flat(Infinity) : [value]) {
      if (item === null || item === undefined || item === '') {
        blanks += 1;
        continue;
      }
      const number = typeof item === 'number' ? item : Number(item);
      if (typeof item === 'boolean' || !Number.isFinite(number)) {
        throw new ToolInputError(
          `reduce cannot ${verb} "${path}": ${JSON.stringify(item)} is not a number. ` +
            'Money is usually an object: select and name its numeric field (for example "amount.raw"). ' +
            'For the earliest or latest date, use "min" or "max".',
        );
      }
      numbers.push(number);
    }
  }
  return { numbers, blanks };
}

function fold(kind: 'sum' | 'avg' | 'min' | 'max', path: string, rows: unknown[]): unknown {
  if (kind === 'min' || kind === 'max') {
    return extreme(kind, path, rows);
  }
  const { numbers, blanks } = numbersAt(rows, path, kind === 'sum' ? 'total' : 'average');
  if (!numbers.length) {
    // Nothing to add is zero: no rows, or a row whose list is empty (a charge with no
    // transactions). A field that is null is not: a 0 there reads as an amount, where the truth
    // is that there was no value.
    return kind === 'sum' && !blanks ? 0 : null;
  }
  const total = sumExactly(numbers);
  return kind === 'sum' ? total : clean(total / numbers.length);
}

/**
 * The smallest or largest value at a path: numbers as numbers, anything else (a date, a name) in
 * the order `sort` puts it. The value comes back as it was, so a date stays a date.
 */
function extreme(kind: 'min' | 'max', path: string, rows: unknown[]): unknown {
  let best: unknown = null;
  let numeric = true;
  for (const row of rows) {
    const value = valueAt(row, path);
    for (const item of Array.isArray(value) ? value.flat(Infinity) : [value]) {
      if (item === null || item === undefined || item === '') {
        continue;
      }
      if (typeof item === 'object') {
        throw new ToolInputError(
          `reduce cannot take the ${kind} of "${path}": it is an object. Name one of its fields (for example "${path}.raw").`,
        );
      }
      if (typeof item === 'boolean') {
        throw new ToolInputError(
          `reduce cannot take the ${kind} of "${path}": ${item} is true or false. Count it with "where" or "groupBy".`,
        );
      }
      numeric &&= typeof item === 'number' || Number.isFinite(Number(item));
      if (best === null) {
        best = item;
        continue;
      }
      const order = compare(item, best);
      if (kind === 'min' ? order < 0 : order > 0) {
        best = item;
      }
    }
  }
  // An amount that came over the wire as text ("10.5") is still a number to the reader.
  return best !== null && numeric ? Number(best) : best;
}

/**
 * Adds decimal amounts without the drift of binary floating point: each number is scaled to an
 * integer by its own number of decimals, so 0.1 + 0.2 is 0.3.
 */
function sumExactly(numbers: number[]): number {
  let decimals = 0;
  for (const number of numbers) {
    const text = String(number);
    const point = text.indexOf('.');
    if (text.includes('e') || text.includes('E')) {
      return clean(numbers.reduce((total, value) => total + value, 0));
    }
    if (point !== -1) {
      decimals = Math.max(decimals, text.length - point - 1);
    }
  }
  const scale = 10 ** Math.min(decimals, 8);
  let total = 0;
  for (const number of numbers) {
    total += Math.round(number * scale);
  }
  return Number.isSafeInteger(total) ? total / scale : clean(numbers.reduce((a, b) => a + b, 0));
}

function clean(number: number): number {
  return Number(number.toFixed(8));
}

function holds(actual: unknown, condition: NonNullable<ReduceSpec['where']>[number]): boolean {
  const isEmpty =
    actual === null ||
    actual === undefined ||
    actual === '' ||
    (Array.isArray(actual) && actual.every(item => item === null || item === undefined));
  switch (condition.op) {
    case 'empty':
      return isEmpty;
    case 'notEmpty':
      return !isEmpty;
    case 'in': {
      const allowed = Array.isArray(condition.value) ? condition.value : [condition.value];
      return anyOf(actual, item => allowed.some(candidate => compare(item, candidate) === 0));
    }
    case 'contains': {
      const needle = String(condition.value ?? '').toLowerCase();
      return anyOf(actual, item =>
        String(item ?? '')
          .toLowerCase()
          .includes(needle),
      );
    }
    case '=':
      return anyOf(actual, item => compare(item, condition.value) === 0);
    case '!=':
      return !anyOf(actual, item => compare(item, condition.value) === 0);
    default: {
      if (isEmpty) {
        return false;
      }
      const test = (order: number) =>
        condition.op === '<'
          ? order < 0
          : condition.op === '<='
            ? order <= 0
            : condition.op === '>'
              ? order > 0
              : order >= 0;
      return anyOf(actual, item => item != null && test(compare(item, condition.value)));
    }
  }
}

/** A condition on a path that goes through a list holds when it holds for any item. */
function anyOf(value: unknown, test: (item: unknown) => boolean): boolean {
  return Array.isArray(value) ? value.flat(Infinity).some(test) : test(value);
}

/** Numbers compare as numbers (also when written as strings), everything else as text. */
function compare(a: unknown, b: unknown): number {
  if (a === b) {
    return 0;
  }
  if (a === null || a === undefined) {
    return b === null || b === undefined ? 0 : -1;
  }
  if (b === null || b === undefined) {
    return 1;
  }
  const left = typeof a === 'number' ? a : typeof a === 'string' && a.trim() ? Number(a) : NaN;
  const right = typeof b === 'number' ? b : typeof b === 'string' && b.trim() ? Number(b) : NaN;
  if (Number.isFinite(left) && Number.isFinite(right)) {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  const leftText = String(a);
  const rightText = String(b);
  return leftText < rightText ? -1 : leftText > rightText ? 1 : 0;
}
