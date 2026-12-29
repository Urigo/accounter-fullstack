import type {
  ComparisonStatus,
  Difference,
  ReportComparison,
  ReportOutcome,
  Scalar,
} from './types.js';

/**
 * Compares what two versions of the code returned for the same report, as data: line by line and
 * field by field, never as rendered text. Rows of a list are matched by what identifies them (a
 * form line's code, a document's id, an account), not by their position, so one added row does not
 * make every row after it look changed.
 */

export type CompareOptions = {
  /** See `ReportDefinition.rowKeys`. */
  rowKeys?: Record<string, string[]>;
  /**
   * Paths of files that were split into lines. Two files of the same length are compared line by
   * line, so a changed line shows both versions; otherwise as a set of lines.
   */
  lineFields?: readonly string[];
  /** Paths (`a.b.c`, field names only) that are not compared: one side's API lacks them. */
  ignore?: ReadonlySet<string>;
};

const DEFAULT_ROW_KEYS = ['code', 'key', 'id'];
const NAME_FIELDS = ['label', 'name', 'title', 'description'];
/** Amounts closer than this are the same amount: sums of floats differ in their last bits. */
const EPSILON = 1e-6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = Record<string, unknown>;

const isScalar = (value: unknown): value is Scalar | undefined =>
  value === null || value === undefined || typeof value !== 'object';
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
/** `{ id }` alone: a reference to something else (a charge, a document), compared by its id. */
const isReference = (value: unknown): value is { id: string } =>
  isRow(value) && Object.keys(value).length === 1 && isScalar(value.id) && value.id !== undefined;

const read = (row: Row, path: string): unknown =>
  path.split('.').reduce<unknown>((value, name) => (isRow(value) ? value[name] : undefined), row);

function sameScalar(base: Scalar | undefined, head: Scalar | undefined): boolean {
  if (typeof base === 'number' && typeof head === 'number') {
    return Math.abs(base - head) <= EPSILON;
  }
  return base === head;
}

const short = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;

/** One line that says what a row or a value is, for a row only one side has. */
export function summarize(value: unknown): Scalar {
  if (isScalar(value)) {
    return value ?? null;
  }
  if (Array.isArray(value)) {
    return short(value.map(item => String(summarize(item))).join(' | '), 200);
  }
  const row = value as Row;
  if (typeof row.raw === 'number') {
    return row.raw;
  }
  if (isReference(row)) {
    return row.id;
  }
  const parts: string[] = [];
  for (const [name, inner] of Object.entries(row)) {
    if (inner === null || inner === undefined || Array.isArray(inner)) {
      continue;
    }
    const text = summarize(inner);
    if (text !== null && text !== '') {
      parts.push(`${name}=${text}`);
    }
  }
  return short(parts.join(', '), 200);
}

function rowName(row: Row, keyPath: string): string | null {
  const holder = keyPath.includes('.') ? read(row, keyPath.split('.').slice(0, -1).join('.')) : row;
  if (!isRow(holder)) {
    return null;
  }
  for (const field of NAME_FIELDS) {
    const value = holder[field];
    if (typeof value === 'string' && value.trim()) {
      return short(value.trim(), 40);
    }
  }
  return null;
}

function rowLabel(row: Row, keyPath: string, key: string): string {
  const name = rowName(row, keyPath);
  if (UUID.test(key)) {
    return name ? `${name} ${key.slice(0, 8)}` : key;
  }
  return name && name !== key ? `${key} ${name}` : key;
}

function countValues(values: Scalar[]): Map<Scalar, number> {
  const counts = new Map<Scalar, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

class Comparer {
  readonly differences: Difference[] = [];

  constructor(private readonly options: CompareOptions) {}

  private add(
    kind: Difference['kind'],
    path: string,
    base: Scalar | undefined,
    head: Scalar | undefined,
  ) {
    const delta =
      typeof base === 'number' && typeof head === 'number'
        ? Math.round((head - base) * 1e6) / 1e6
        : null;
    this.differences.push({ path, kind, base, head, delta });
  }

  private keysFor(fields: string[]): string[] {
    const { rowKeys = {} } = this.options;
    return rowKeys[fields.join('.')] ?? rowKeys[`*.${fields.at(-1)}`] ?? DEFAULT_ROW_KEYS;
  }

  /** A list of plain values, compared as a set: what one side has and the other lacks. */
  private compareSet(base: Scalar[], head: Scalar[], path: string) {
    const baseCounts = countValues(base);
    const headCounts = countValues(head);
    for (const value of new Set([...baseCounts.keys(), ...headCounts.keys()])) {
      const difference = (headCounts.get(value) ?? 0) - (baseCounts.get(value) ?? 0);
      for (let i = 0; i < Math.abs(difference); i += 1) {
        if (difference < 0) {
          this.add('only_base', path, value, undefined);
        } else {
          this.add('only_head', path, undefined, value);
        }
      }
    }
  }

  private compareRows(base: Row[], head: Row[], fields: string[], path: string) {
    const all = [...base, ...head];
    const keyPath =
      this.keysFor(fields).find(candidate =>
        all.every(row => {
          const value = read(row, candidate);
          return value !== null && value !== undefined && isScalar(value);
        }),
      ) ?? null;
    // Rows with nothing to tell them apart by are matched by their whole content.
    const keyOf = (row: Row) =>
      keyPath === null ? JSON.stringify(row) : String(read(row, keyPath));
    const index = (rows: Row[]) => {
      const byKey = new Map<string, Row>();
      const seen = new Map<string, number>();
      for (const row of rows) {
        const key = keyOf(row);
        const count = (seen.get(key) ?? 0) + 1;
        seen.set(key, count);
        byKey.set(count === 1 ? key : `${key} #${count}`, row);
      }
      return byKey;
    };
    const baseRows = index(base);
    const headRows = index(head);
    for (const key of new Set([...baseRows.keys(), ...headRows.keys()])) {
      const baseRow = baseRows.get(key);
      const headRow = headRows.get(key);
      // A row matched by its content is its own description: the line that follows says it all.
      const label =
        keyPath === null ? path : `${path}[${rowLabel((baseRow ?? headRow)!, keyPath, key)}]`;
      if (baseRow && headRow) {
        this.compare(baseRow, headRow, fields, label);
      } else if (baseRow) {
        this.add('only_base', label, summarize(baseRow), undefined);
      } else {
        this.add('only_head', label, undefined, summarize(headRow));
      }
    }
  }

  private compareLists(base: unknown[], head: unknown[], fields: string[], path: string) {
    const sample = [...base, ...head].find(item => item !== null && item !== undefined);
    if (sample === undefined) {
      return;
    }
    if (
      this.options.lineFields?.includes(fields.join('.')) &&
      base.length === head.length &&
      base.every(isScalar)
    ) {
      base.forEach((line, i) => this.compare(line, head[i], [], `${path}[line ${i + 1}]`));
    } else if (isScalar(sample)) {
      this.compareSet(base as Scalar[], head as Scalar[], path);
    } else if (isReference(sample)) {
      const ids = (list: unknown[]) => list.map(item => (item as { id: Scalar }).id);
      this.compareSet(ids(base), ids(head), path);
    } else if (Array.isArray(sample)) {
      // A table: rows by position, each row as one line.
      for (let i = 0; i < Math.max(base.length, head.length); i += 1) {
        const [baseRow, headRow] = [base[i], head[i]];
        const label = `${path}[row ${i + 1}]`;
        if (baseRow === undefined) {
          this.add('only_head', label, undefined, summarize(headRow));
        } else if (headRow === undefined) {
          this.add('only_base', label, summarize(baseRow), undefined);
        } else if (summarize(baseRow) !== summarize(headRow)) {
          this.add('changed', label, summarize(baseRow), summarize(headRow));
        }
      }
    } else {
      this.compareRows(base as Row[], head as Row[], fields, path);
    }
  }

  compare(base: unknown, head: unknown, fields: string[], path: string) {
    if (fields.length && this.options.ignore?.has(fields.join('.'))) {
      return;
    }
    if (Array.isArray(base) || Array.isArray(head)) {
      this.compareLists(
        Array.isArray(base) ? base : [],
        Array.isArray(head) ? head : [],
        fields,
        path,
      );
      return;
    }
    if (isReference(base) || isReference(head)) {
      [base, head] = [summarize(base), summarize(head)];
    }
    if (isRow(base) && isRow(head)) {
      for (const name of new Set([...Object.keys(base), ...Object.keys(head)])) {
        // An amount's figure reads as the amount itself: `totalVat`, not `totalVat.raw`.
        const inner = name === 'raw' ? path : path ? `${path}.${name}` : name;
        this.compare(base[name], head[name], [...fields, name], inner);
      }
      return;
    }
    if (isRow(base) || isRow(head)) {
      // Something on one side and nothing (or a plain value) on the other.
      const [baseValue, headValue] = [summarize(base), summarize(head)];
      if (base === null || base === undefined) {
        this.add('only_head', path, undefined, headValue);
      } else if (head === null || head === undefined) {
        this.add('only_base', path, baseValue, undefined);
      } else {
        this.add('changed', path, baseValue, headValue);
      }
      return;
    }
    const [baseValue, headValue] = [base as Scalar | undefined, head as Scalar | undefined];
    if (!sameScalar(baseValue ?? null, headValue ?? null)) {
      this.add('changed', path, baseValue ?? null, headValue ?? null);
    }
  }
}

/** The differences between two versions of one report's data. Empty when they agree. */
export function compareData(
  base: unknown,
  head: unknown,
  options: CompareOptions = {},
): Difference[] {
  const comparer = new Comparer(options);
  // The response's single root field is left out of the paths: every line would repeat it.
  if (isRow(base) && isRow(head)) {
    for (const name of new Set([...Object.keys(base), ...Object.keys(head)])) {
      comparer.compare(base[name], head[name], [name], '');
    }
  } else {
    comparer.compare(base, head, [], '');
  }
  return comparer.differences;
}

/** A field path as the comparison names it: without arguments, variables or fragments. */
const plainField = (path: string) => !/[($]| on /.test(path);

export function compareOutcome(
  base: ReportOutcome | undefined,
  head: ReportOutcome | undefined,
  options: Pick<CompareOptions, 'rowKeys' | 'lineFields'> = {},
): ReportComparison {
  const known = (base ?? head)!;
  const baseStatus = base?.status ?? 'unavailable';
  const headStatus = head?.status ?? 'unavailable';
  const baseSkipped = new Set(base?.skippedFields ?? []);
  const headSkipped = new Set(head?.skippedFields ?? []);
  const comparison: ReportComparison = {
    ownerId: known.ownerId,
    report: known.report,
    period: known.period,
    status: 'unchanged',
    baseMessage: base?.message ?? null,
    headMessage: head?.message ?? null,
    differences: [],
    // What the base's API lacks is what only the head has, and the other way round.
    fieldsOnlyInHead: [...baseSkipped].filter(field => !headSkipped.has(field)),
    fieldsOnlyInBase: [...headSkipped].filter(field => !baseSkipped.has(field)),
  };
  let status: ComparisonStatus;
  if (baseStatus === 'unavailable' || headStatus === 'unavailable') {
    status =
      baseStatus === headStatus
        ? 'unavailable'
        : baseStatus === 'unavailable'
          ? 'only_head'
          : 'only_base';
  } else if (baseStatus === 'error' && headStatus === 'error') {
    status = base!.message === head!.message ? 'failing' : 'error_changed';
  } else if (headStatus === 'error') {
    status = 'broken';
  } else if (baseStatus === 'error') {
    status = 'fixed';
  } else {
    comparison.differences = compareData(base!.data, head!.data, {
      ...options,
      ignore: new Set(
        [...comparison.fieldsOnlyInBase, ...comparison.fieldsOnlyInHead].filter(plainField),
      ),
    });
    status = comparison.differences.length ? 'changed' : 'unchanged';
  }
  return { ...comparison, status };
}

const outcomeKey = (outcome: Pick<ReportOutcome, 'ownerId' | 'report' | 'period'>) =>
  `${outcome.ownerId}|${outcome.report}|${outcome.period}`;

/** Every report of the two sides, paired, in the order the base ran them. */
export function compareSides(
  base: ReportOutcome[],
  head: ReportOutcome[],
  optionsByReport: Record<string, Pick<CompareOptions, 'rowKeys' | 'lineFields'>> = {},
): ReportComparison[] {
  const headByKey = new Map(head.map(outcome => [outcomeKey(outcome), outcome]));
  const comparisons = base.map(outcome => {
    const key = outcomeKey(outcome);
    const other = headByKey.get(key);
    headByKey.delete(key);
    return compareOutcome(outcome, other, optionsByReport[outcome.report]);
  });
  for (const outcome of headByKey.values()) {
    comparisons.push(compareOutcome(undefined, outcome, optionsByReport[outcome.report]));
  }
  return comparisons;
}
