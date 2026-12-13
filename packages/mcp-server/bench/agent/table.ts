/**
 * Reads the text the schema-native tools return (see `src/native/encode.ts`) back into values and
 * rows. The benchmark uses it to check that a compact result says the same as the JSON of the
 * per-capability tools; that it can be read back at all is the proof that nothing was lost.
 */

export type Row = Record<string, string | null>;

export interface ReadResult {
  /** `path: value` lines. */
  values: Map<string, string>;
  /** Tables by the path in their title. `#` and `^` are kept as columns. */
  tables: Map<string, Row[]>;
  /** For a table that was cut: the total it announced. */
  totals: Map<string, number>;
}

const TABLE_TITLE = /^(\S+) \((?:(\d+) rows?|rows (\d+)-(\d+) of (\d+))(?:; .*)?\)$/;
const VALUE_LINE = /^([\w.]+): (.*)$/;

export function readResult(text: string): ReadResult {
  const values = new Map<string, string>();
  const tables = new Map<string, Row[]>();
  const totals = new Map<string, number>();
  const lines = text.split('\n');

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const title = TABLE_TITLE.exec(line);
    if (!title) {
      const value = VALUE_LINE.exec(line);
      if (value) {
        values.set(value[1]!, value[2]!);
      }
      continue;
    }
    const path = title[1]!;
    const count = title[2] ? Number(title[2]) : Number(title[4]) - Number(title[3]) + 1;
    if (title[5]) {
      totals.set(path, Number(title[5]));
    }

    const shared: Row = {};
    while (/^((same|empty) for all rows|null rows): /.test(lines[index + 1] ?? '')) {
      index += 1;
      const note = lines[index]!;
      const body = note.slice(note.indexOf(': ') + 2);
      if (note.startsWith('null rows')) {
        // The rows themselves are there, with every cell empty.
        continue;
      }
      if (note.startsWith('same')) {
        Object.assign(shared, sharedPairs(body));
      } else {
        for (const column of body.split(', ')) {
          shared[column] = null;
        }
      }
    }

    const header = splitCells(lines[index + 1] ?? '');
    index += 1;
    const rows: Row[] = [];
    for (let read = 0; read < count; read += 1) {
      index += 1;
      const cells = splitCells(lines[index] ?? '');
      const row: Row = { ...shared };
      header.forEach((column, position) => {
        row[column] = cells[position] === '' ? null : (cells[position] ?? null);
      });
      rows.push(row);
    }
    tables.set(path, rows);
  }
  return { values, tables, totals };
}

/** `a=1, b.c=two words, d="x, y"`: a value with a comma in it is a JSON string. */
function sharedPairs(body: string): Row {
  const pairs: Row = {};
  let position = 0;
  while (position < body.length) {
    const equals = body.indexOf('=', position);
    const name = body.slice(position, equals);
    let end: number;
    if (body[equals + 1] === '"') {
      end = equals + 2;
      while (end < body.length && body[end] !== '"') {
        end += body[end] === '\\' ? 2 : 1;
      }
      end += 1;
      pairs[name] = JSON.parse(body.slice(equals + 1, end)) as string;
    } else {
      const comma = body.indexOf(', ', equals);
      end = comma === -1 ? body.length : comma;
      pairs[name] = body.slice(equals + 1, end);
    }
    position = end + 2;
  }
  return pairs;
}

/** Cells of one line. A cell that holds the separator or a line break is a JSON string. */
function splitCells(line: string): string[] {
  const cells: string[] = [];
  let position = 0;
  while (position <= line.length) {
    if (line[position] === '"') {
      let end = position + 1;
      while (end < line.length && line[end] !== '"') {
        end += line[end] === '\\' ? 2 : 1;
      }
      cells.push(JSON.parse(line.slice(position, end + 1)) as string);
      position = end + 2;
    } else {
      const end = line.indexOf('|', position);
      cells.push(line.slice(position, end === -1 ? line.length : end));
      position = (end === -1 ? line.length : end) + 1;
    }
  }
  return cells;
}

/** A list cell (`[A, B]`) as its items. */
export function listCell(cell: string | null | undefined): string[] {
  if (!cell || cell === '[]') {
    return [];
  }
  return cell
    .slice(1, -1)
    .split(', ')
    .map(item => (item.startsWith('"') ? (JSON.parse(item) as string) : item));
}
