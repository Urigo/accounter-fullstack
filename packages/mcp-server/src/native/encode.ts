/**
 * Turns a GraphQL result into text a model reads cheaply and precisely.
 *
 * JSON repeats every key on every row, which is most of what a list result weighs. Here a list of
 * objects is a table: its columns named once, one line per row. Everything else is a
 * `path: value` line. There are only those two forms, so there is nothing to learn:
 *
 *     charges.pageInfo.hasNextPage: true
 *     charges.nodes (3 rows)
 *     same for all rows: totalAmount.currency=ILS
 *     id|userDescription|totalAmount.raw
 *     c1|Office rent|-5000
 *     c2|Hosting|-120.5
 *     c3||-80
 *
 * - Nested objects become dotted columns (`totalAmount.raw`).
 * - A list inside a row becomes its own table. Its `^` column holds the `#` of the row it belongs
 *   to, so nothing is repeated and nothing is lost.
 * - A list of objects with one value each (`tags { name }`, `amounts { amount { raw } }`) stays in
 *   its row, as a list of those values.
 * - A column that is empty in every row, or the same in every row, is said once above the table.
 * - An empty cell is null. An empty string is `""`.
 * - A number is printed without the noise of binary floating point: 0.30000000000000004 is 0.3.
 *
 * The result is bounded: when it does not fit the budget, the heaviest list is cut to the rows
 * that fit and the text says which rows those are and how to get the next ones. Rows are never
 * dropped silently, and a value is never cut in the middle.
 */

export interface EncodeOptions {
  /** Upper bound for the text, in characters. */
  budget: number;
  /** Rows of the heaviest list to skip: continues a result that was cut. */
  offset?: number;
  /** `json` gives the result as minified JSON, bounded in the same way. */
  format?: 'table' | 'json';
}

export interface ResultWindow {
  /** Path of the list that was cut, as shown in the text. */
  path: string;
  /** First row shown, 1-based. */
  from: number;
  /** Last row shown. */
  to: number;
  total: number;
}

export interface Encoded {
  text: string;
  /** Set when only part of the heaviest list is shown. */
  window?: ResultWindow;
}

/** The result cannot be shown within the budget even one row at a time. */
export class ResultTooLargeError extends Error {
  constructor(
    public readonly size: number,
    public readonly budget: number,
    public readonly listPath: string | null,
  ) {
    super('The result does not fit the response budget');
    this.name = 'ResultTooLargeError';
  }
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

interface PrimaryList {
  /** Object keys from the root to the list. Lists of one item on the way are stepped through. */
  keys: string[];
  items: Json[];
  weight: number;
}

export function encodeResult(data: unknown, options: EncodeOptions): Encoded {
  const value = (data ?? null) as Json;
  const format = options.format ?? 'table';
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  const primary = findPrimaryList(value);

  const render = (from: number, to: number | null): string => {
    if (!primary || (from === 0 && to === null)) {
      return format === 'json' ? JSON.stringify(value) : renderText(value, new Map());
    }
    const end = to ?? primary.items.length;
    const sliced = replaceAt(value, primary.keys, primary.items.slice(from, end));
    const path = primary.keys.join('.');
    return format === 'json'
      ? JSON.stringify(sliced)
      : renderText(sliced, new Map([[path, { offset: from, total: primary.items.length }]]));
  };

  if (!primary) {
    const text = render(0, null);
    if (text.length > options.budget) {
      throw new ResultTooLargeError(text.length, options.budget, null);
    }
    return { text };
  }

  const total = primary.items.length;
  const path = primary.keys.join('.');
  if (offset >= total && offset > 0) {
    return {
      text: `${path}: no more rows (${total} in all).`,
      window: { path, from: total + 1, to: total, total },
    };
  }

  const whole = render(offset, null);
  if (whole.length <= options.budget) {
    return offset === 0
      ? { text: whole }
      : { text: whole, window: { path, from: offset + 1, to: total, total } };
  }

  // The most rows that fit, found by bisection: a row's size is not known before it is rendered.
  let low = 0;
  let high = total - offset;
  let best: string | null = null;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const text = render(offset, offset + middle);
    if (text.length <= options.budget) {
      low = middle;
      best = text;
    } else {
      high = middle - 1;
    }
  }
  if (low === 0 || best === null) {
    throw new ResultTooLargeError(render(offset, offset + 1).length, options.budget, path);
  }
  return { text: best, window: { path, from: offset + 1, to: offset + low, total } };
}

/** Paths of every list of objects in a result, for messages that have to name one. */
export function listPaths(data: unknown): string[] {
  const paths: string[] = [];
  const walk = (value: Json, path: string) => {
    if (Array.isArray(value)) {
      if (value.some(isRecord)) {
        paths.push(path);
        const keys = new Set(value.filter(isRecord).flatMap(item => Object.keys(item)));
        for (const key of keys) {
          const nested = value.filter(isRecord).flatMap(item => {
            const child = item[key];
            return Array.isArray(child) ? child : isRecord(child) ? [child] : [];
          });
          if (nested.length) {
            walk(nested, `${path}.${key}`);
          }
        }
      }
    } else if (isRecord(value)) {
      for (const [key, child] of Object.entries(value)) {
        walk(child, path ? `${path}.${key}` : key);
      }
    }
  };
  walk((data ?? null) as Json, '');
  return [...new Set(paths)];
}

function isRecord(value: Json | undefined): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScalar(value: Json | undefined): value is null | boolean | number | string {
  return value === null || value === undefined || typeof value !== 'object';
}

/** The list that weighs most, reached from the root through objects and one-item lists. */
function findPrimaryList(root: Json): PrimaryList | null {
  let best: PrimaryList | null = null;
  const walk = (value: Json, keys: string[]) => {
    if (Array.isArray(value)) {
      if (value.length === 1 && isRecord(value[0])) {
        walk(value[0], keys);
      } else if (value.length > 1) {
        const weight = JSON.stringify(value).length;
        if (!best || weight > best.weight) {
          best = { keys, items: value, weight };
        }
      }
    } else if (isRecord(value)) {
      for (const [key, child] of Object.entries(value)) {
        walk(child, [...keys, key]);
      }
    }
  };
  walk(root, []);
  return best;
}

/** A copy of `root` with the list at `keys` replaced. Only the path to it is copied. */
function replaceAt(root: Json, keys: string[], items: Json[]): Json {
  const step = (value: Json, depth: number): Json => {
    if (Array.isArray(value)) {
      return depth === keys.length ? items : [step(value[0]!, depth)];
    }
    if (isRecord(value)) {
      const key = keys[depth]!;
      return { ...value, [key]: step(value[key]!, depth + 1) };
    }
    return value;
  };
  return step(root, 0);
}

interface Numbering {
  offset: number;
  total: number;
}

interface Table {
  path: string;
  rows: Array<Map<string, Json>>;
  /** For a list inside a row: the path of the table it hangs off and each row's parent number. */
  parent?: { path: string; numbers: number[] };
  children: Table[];
  /** Positions in `rows` of the items that were null where the others are objects. */
  nullRows: number[];
}

function renderText(root: Json, numbering: Map<string, Numbering>): string {
  const lines: string[] = [];
  const tables: Table[] = [];

  const walk = (value: Json, path: string) => {
    if (Array.isArray(value)) {
      if (!value.length) {
        lines.push(`${path}: (none)`);
      } else if (value.every(isScalar)) {
        lines.push(`${path}: ${formatList(value)}`);
      } else {
        tables.push(buildTable(path, value, numbering));
      }
    } else if (isRecord(value)) {
      const entries = Object.entries(value);
      if (!entries.length) {
        lines.push(`${path || 'result'}: {}`);
      }
      for (const [key, child] of entries) {
        walk(child, path ? `${path}.${key}` : key);
      }
    } else {
      lines.push(`${path || 'result'}: ${formatScalar(value, false)}`);
    }
  };
  walk(root, '');

  const emit = (table: Table) => {
    printTable(table, numbering.get(table.path), lines);
    for (const child of table.children) {
      emit(child);
    }
  };
  for (const table of tables) {
    emit(table);
  }
  return lines.join('\n');
}

function buildTable(path: string, items: Json[], numbering: Map<string, Numbering>): Table {
  // The cut list can be a table inside a row (a list reached through a one-item list), and the
  // `^` of its own lists has to name its rows by the `#` they are printed with.
  const rowOffset = numbering.get(path)?.offset ?? 0;
  const rows: Array<Map<string, Json>> = [];
  /** Lists found inside rows, by column: which row each came from. */
  const lists = new Map<string, Array<{ row: number; items: Json[] }>>();

  const flatten = (value: Json, column: string, row: number, cells: Map<string, Json>) => {
    if (Array.isArray(value)) {
      let entries = lists.get(column);
      if (!entries) {
        entries = [];
        lists.set(column, entries);
      }
      entries.push({ row, items: value });
      // Keeps the column's place among the others; the value is filled in below.
      cells.set(column, null);
    } else if (isRecord(value)) {
      const entries = Object.entries(value);
      if (!entries.length) {
        cells.set(column, null);
      }
      for (const [key, child] of entries) {
        flatten(child, column ? `${column}.${key}` : key, row, cells);
      }
    } else {
      cells.set(column, value);
    }
  };

  // A list of objects with a null in it (a lookup by ids, one of which does not exist) keeps the
  // null as a row, so the rows still line up with what was asked for. It is said to be null in a
  // line of its own: a row of empty cells reads as an object whose fields are all null.
  const ofRecords = items.some(isRecord);
  const nullRows: number[] = [];
  for (const [row, item] of items.entries()) {
    const cells = new Map<string, Json>();
    if (isRecord(item)) {
      flatten(item, '', row, cells);
    } else if (item === null && ofRecords) {
      nullRows.push(row);
    } else {
      cells.set('value', item);
    }
    rows.push(cells);
  }

  const children: Table[] = [];
  for (const [column, entries] of lists) {
    const all = entries.flatMap(entry => entry.items);
    const onlyLeaf = sharedOnlyLeaf(all);
    if (all.every(isScalar)) {
      for (const entry of entries) {
        rows[entry.row]!.set(column, entry.items);
      }
    } else if (onlyLeaf) {
      // A list of objects with one value each (`tags { name }`, `amounts { amount { raw } }`)
      // reads better as a list of that value than as a table of one column.
      const name = `${column}.${onlyLeaf.join('.')}`;
      for (const row of rows) {
        renameKey(row, column, name);
      }
      for (const entry of entries) {
        rows[entry.row]!.set(
          name,
          entry.items.map(item => leafAt(item, onlyLeaf)),
        );
      }
    } else {
      for (const row of rows) {
        row.delete(column);
      }
      const child = buildTable(`${path}.${column}`, all, numbering);
      child.parent = {
        path,
        numbers: entries.flatMap(entry => entry.items.map(() => rowOffset + entry.row + 1)),
      };
      children.push(child);
    }
  }
  return { path, rows, children, nullRows };
}

/**
 * The one path every item holds a value at, when all items are objects with a single scalar in
 * them, however deep: `["name"]` for `{ name }`, `["amount", "raw"]` for `{ amount: { raw } }`.
 * An object that is null on the way (`{ amount: null }`) is a null at that path.
 */
function sharedOnlyLeaf(items: Json[]): string[] | null {
  let shared: string[] | null = null;
  const partial: string[][] = [];
  for (const item of items) {
    const path: string[] = [];
    let value: Json = item;
    while (isRecord(value)) {
      const keys = Object.keys(value);
      if (keys.length !== 1) {
        return null;
      }
      path.push(keys[0]!);
      value = value[keys[0]!]!;
    }
    if (!path.length || !isScalar(value)) {
      return null;
    }
    if (value === null) {
      // Could be the leaf, or an object that is null here: any path that starts like this fits.
      partial.push(path);
      continue;
    }
    if (shared && shared.join('.') !== path.join('.')) {
      return null;
    }
    shared = path;
  }
  // Nothing but nulls: the longest path seen is the best name there is.
  shared ??= partial.reduce<string[] | null>(
    (longest, path) => (!longest || path.length > longest.length ? path : longest),
    null,
  );
  if (!shared) {
    return null;
  }
  const full = shared;
  return partial.every(path => path.every((key, index) => full[index] === key)) ? full : null;
}

function leafAt(item: Json, path: string[]): Json {
  let value: Json = item;
  for (const key of path) {
    if (!isRecord(value)) {
      return null;
    }
    value = value[key] ?? null;
  }
  return value;
}

function renameKey(row: Map<string, Json>, from: string, to: string): void {
  if (!row.has(from)) {
    return;
  }
  // Rebuilt, so the column keeps its position.
  const entries = [...row.entries()].map(
    ([key, value]) => [key === from ? to : key, value] as const,
  );
  row.clear();
  for (const [key, value] of entries) {
    row.set(key, value);
  }
}

/** Rows from which a `#` column is worth its tokens: it is what makes a long table countable. */
const NUMBERED_FROM = 10;
/** Rows from which a value shared by all of them is said once instead of on every row. */
const HOIST_FROM = 3;
/** How many null rows are listed by position. */
const NULL_ROWS_LISTED = 30;

function printTable(table: Table, numbering: Numbering | undefined, lines: string[]): void {
  const { rows } = table;
  const offset = numbering?.offset ?? 0;
  const total = numbering?.total ?? rows.length;

  let title: string;
  if (numbering && (offset > 0 || rows.length < total)) {
    title = `${table.path} (rows ${offset + 1}-${offset + rows.length} of ${total})`;
  } else {
    title = `${table.path} (${rows.length} ${rows.length === 1 ? 'row' : 'rows'})`;
  }
  if (table.parent) {
    title = `${title.slice(0, -1)}; ^ is the # of its ${table.parent.path} row)`;
  }
  lines.push(title);

  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const column of row.keys()) {
      if (!seen.has(column)) {
        seen.add(column);
        columns.push(column);
      }
    }
  }

  const empty: string[] = [];
  const same: string[] = [];
  const shown: string[] = [];
  for (const column of columns) {
    const values = rows.map(row => row.get(column) ?? null);
    // A list that is empty in every row says as little as a null in every row.
    if (values.every(value => value === null || (Array.isArray(value) && !value.length))) {
      // An object that is null in some rows leaves its own name behind as a column, next to
      // the dotted columns of the rows where it is set. Those already show the nulls as empty
      // cells, and "empty for all rows" would be false of the object.
      if (!columns.some(other => other.startsWith(`${column}.`))) {
        empty.push(column);
      }
    } else if (
      rows.length >= HOIST_FROM &&
      values.every(value => isScalar(value) && value === values[0])
    ) {
      same.push(`${column}=${formatShared(values[0] as string)}`);
    } else {
      shown.push(column);
    }
  }
  if (same.length) {
    lines.push(`same for all rows: ${same.join(', ')}`);
  }
  if (empty.length) {
    lines.push(`empty for all rows: ${empty.join(', ')}`);
  }
  if (table.nullRows.length) {
    const positions = table.nullRows.map(index => offset + index + 1);
    const listed = positions.slice(0, NULL_ROWS_LISTED).join(', ');
    lines.push(
      `null rows: ${listed}${positions.length > NULL_ROWS_LISTED ? ', …' : ''} (nothing came back there: for a lookup by ids, that id does not exist)`,
    );
  }

  const numbered = rows.length >= NUMBERED_FROM || table.children.length > 0 || offset > 0;
  const header = [...(numbered ? ['#'] : []), ...(table.parent ? ['^'] : []), ...shown];
  if (!header.length) {
    return;
  }
  lines.push(header.join('|'));
  for (const [index, row] of rows.entries()) {
    const cells = shown.map(column => formatCell(row.get(column) ?? null));
    lines.push(
      [
        ...(numbered ? [String(offset + index + 1)] : []),
        ...(table.parent ? [String(table.parent.numbers[index])] : []),
        ...cells,
      ].join('|'),
    );
  }
}

function formatCell(value: Json): string {
  if (Array.isArray(value)) {
    return value.every(isScalar) ? formatList(value) : JSON.stringify(value);
  }
  if (isRecord(value)) {
    return JSON.stringify(value);
  }
  return formatScalar(value, true);
}

/** A value in the "same for all rows" line. Commas separate its pairs, so a value with one is quoted. */
function formatShared(value: null | boolean | number | string): string {
  const text = formatScalar(value, true);
  return typeof value === 'string' && value.includes(',') && !text.startsWith('"')
    ? JSON.stringify(value)
    : text;
}

function formatList(values: Json[]): string {
  return `[${values
    .map(value =>
      typeof value === 'string' && (value === '' || /[,[\]|"\n\r]|^\s|\s$/.test(value))
        ? JSON.stringify(value)
        : formatScalar(value as string, true),
    )
    .join(', ')}]`;
}

/**
 * A sum the server computed in binary floating point comes back as 1234.5600000000002. Fifteen
 * significant digits is as many as a double holds exactly, so rounding to them removes that noise
 * and never changes an amount. Whole numbers are left alone.
 *
 * A sum of many amounts drifts further than that: -981.669999999998, 241.651560000006. Such a
 * number still fills all fifteen digits, and ends in a long run of nines or zeros before the last
 * few: it is rounded where the run starts. A number with fewer digits is what it says it is
 * (1.000001 is a rate, not noise) and is left alone.
 */
export function formatNumber(value: number): string {
  if (Number.isInteger(value) || !Number.isFinite(value)) {
    return String(value);
  }
  const text = String(Number(value.toPrecision(15)));
  const drift = /^-?\d+\.(\d*?)(?:0{5,}|9{5,})\d{1,3}$/.exec(text);
  if (!drift || significantDigits(text) < 15) {
    return text;
  }
  return String(Number(value.toFixed(drift[1]!.length)));
}

function significantDigits(text: string): number {
  return text.replace(/^-/, '').replace('.', '').replace(/^0+/, '').length;
}

/**
 * A value as text. A string is quoted only when it would otherwise be misread: when it is empty
 * (an empty cell means null), or holds the column separator or a line break.
 */
function formatScalar(value: null | boolean | number | string, inRow: boolean): string {
  if (value === null || value === undefined) {
    return inRow ? '' : 'null';
  }
  if (typeof value === 'number') {
    return formatNumber(value);
  }
  if (typeof value !== 'string') {
    return String(value);
  }
  if (value === '') {
    return '""';
  }
  const unsafe = inRow ? /[|\n\r]|^["\s]|\s$/ : /[\n\r]|^["\s]|\s$/;
  return unsafe.test(value) ? JSON.stringify(value) : value;
}
