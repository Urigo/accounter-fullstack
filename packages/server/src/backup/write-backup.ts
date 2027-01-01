import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { constants, crc32, deflateRaw } from 'node:zlib';
import { Zip, type ZipInputFile } from 'fflate';
import { escapeIdentifier, type PoolClient } from 'pg';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { readMe } from './read-me.js';
import type { Sink } from './stream.js';
import { listBackupTables, rowsQuery, type BackupTable } from './tables.js';

export type BackupSummary = { tables: number; rows: number; files: number; bytes: number };

type BackupOptions = { businessId: string; madeAt: Date; sink: Sink };

const ROWS_AT_ONCE = 500;

/** Excel takes a CSV file for UTF-8, and shows its Hebrew, only when it begins with this mark. */
const BYTE_ORDER_MARK = '\uFEFF';

/**
 * Writes everything a business has in Accounter into one ZIP file. It reads all of it as it was at
 * one moment, so the tables agree with each other.
 */
export function writeBackup(db: DBProvider, options: BackupOptions): Promise<BackupSummary> {
  return db.transaction(client => writeFrom(client, options), { snapshot: true });
}

async function writeFrom(
  client: PoolClient,
  { businessId, madeAt, sink }: BackupOptions,
): Promise<BackupSummary> {
  await limitTo(client, businessId);
  const zip = new ZipWriter(sink);
  const contents: Row[] = [['file', 'rows', 'bytes', 'sha256']];
  const summary = { tables: 0, rows: 0, files: 0 };

  for (const table of await listBackupTables(client)) {
    const path = `tables/${table.name}.csv`;
    const portions = readRows(client, table);
    let portion = await portions.next();
    if (portion.done) {
      // No file for an empty table. Most businesses use less than half of them.
      contents.push([path, '0', null, null]);
      continue;
    }
    let count = 0;
    const isText = table.columns.map(column => table.texts.includes(column));
    const line = (row: Row) =>
      csvLine(row.map((value, index) => (value && isText[index] ? noFormula(value) : value)));
    const lines = async function* () {
      yield BYTE_ORDER_MARK + csvLine(table.columns);
      while (!portion.done) {
        count += portion.value.length;
        yield portion.value.map(line).join('');
        portion = await portions.next();
      }
    };
    const { bytes, sha256 } = await zip.add(path, lines());
    contents.push([path, String(count), String(bytes), sha256]);
    summary.tables += 1;
    summary.rows += count;

    if (table.file) {
      for await (const { path, content } of readFiles(client, table, table.file)) {
        const { bytes, sha256 } = await zip.add(path, [content]);
        contents.push([path, null, String(bytes), sha256]);
        summary.files += 1;
      }
    }
  }

  await zip.add('contents.csv', [BYTE_ORDER_MARK + contents.map(csvLine).join('')]);
  const text = readMe({ ...(await lookUp(client, businessId)), madeAt });
  await zip.add('README.txt', [BYTE_ORDER_MARK + text]);
  return { ...summary, bytes: await zip.end() };
}

/** From here on the transaction sees this business alone, and writes times as they are in Israel. */
async function limitTo(client: PoolClient, businessId: string): Promise<void> {
  await client.query(
    `SELECT
      set_config('app.current_business_id', $1, true),
      set_config('app.current_business_scope', $2, true),
      set_config('TimeZone', 'Asia/Jerusalem', true),
      set_config('DateStyle', 'ISO, YMD', true)`,
    [businessId, `{${businessId}}`],
  );
}

/** What the text beside the tables says about the business and the database. */
async function lookUp(client: PoolClient, businessId: string) {
  const { rows } = await client.query<{
    name: string | null;
    taxNumber: string | null;
    databaseVersion: string;
  }>(
    `SELECT COALESCE(b.hebrew_name, e.name) AS name, b.vat_number AS "taxNumber",
      (SELECT name FROM accounter_schema.migration ORDER BY date DESC, name DESC LIMIT 1) AS "databaseVersion"
    FROM accounter_schema.financial_entities e
    LEFT JOIN accounter_schema.businesses b ON b.id = e.id
    WHERE e.id = $1`,
    [businessId],
  );
  return rows[0];
}

/** A value as Postgres writes it; null for none. */
type Row = (string | null)[];

/** As Postgres writes each value, which it also reads back without a loss. */
const asText = { getTypeParser: () => String };

/** The rows of a table in portions, so that only one of them is in memory. None for an empty table. */
async function* readRows(client: PoolClient, table: BackupTable): AsyncGenerator<Row[], void> {
  await client.query(`DECLARE backup_rows NO SCROLL CURSOR FOR ${rowsQuery(table)}`);
  for (;;) {
    const { rows } = await client.query<Row>({
      text: `FETCH ${ROWS_AT_ONCE} FROM backup_rows`,
      rowMode: 'array',
      types: asText,
    });
    if (rows.length > 0) {
      yield rows;
    }
    if (rows.length < ROWS_AT_ONCE) {
      break;
    }
  }
  await client.query('CLOSE backup_rows');
}

/** The files that a table holds, one at a time. */
async function* readFiles(
  client: PoolClient,
  table: BackupTable,
  file: NonNullable<BackupTable['file']>,
): AsyncGenerator<{ path: string; content: Uint8Array }> {
  const { rows } = await client.query<{ id: string }>(
    rowsQuery({ ...table, columns: ['id'], key: ['id'] }),
  );
  const columns = [file.name, file.content].map(escapeIdentifier);
  for (const { id } of rows) {
    const { rows } = await client.query<{ name: string; content: Uint8Array | null }>(
      `SELECT ${columns[0]} AS name, ${columns[1]} AS content
      FROM accounter_schema.${escapeIdentifier(table.name)}
      WHERE id = $1`,
      [id],
    );
    const [{ name, content }] = rows;
    if (content) {
      yield { path: `files/${table.name}/${id}/${safeFileName(name)}`, content };
    }
  }
}

/** A name that stays in its folder, and that every system can write. */
export function safeFileName(name: string): string {
  // oxlint-disable-next-line no-control-regex -- control characters are what it takes out
  const safe = name.replace(/[\u0000-\u001F\u007F<>:"/\\|?*]+/g, '_').replace(/^\.+|[. ]+$/g, '');
  return safe.slice(-120) || 'file';
}

const FORMULA = /^\s*['=+\-@＝＋－＠]/;
const NUMBER = /^[+-]?\d[\d.,]*$/;

/**
 * Excel runs a text that begins with one of these signs as a formula, and others write some of the
 * texts, such as the name on an invoice. With a `'` before it, it stays a text. One that begins with a
 * `'` gets another, so that whoever takes one off always has the original.
 */
export function noFormula(text: string): string {
  return FORMULA.test(text) && !NUMBER.test(text) ? `'${text}` : text;
}

/**
 * One line of CSV, as Postgres reads it back (`COPY … FROM … (FORMAT csv, HEADER)`): nothing between
 * the commas is no value, and `""` is an empty text.
 */
export function csvLine(values: Row): string {
  return `${values.map(value => (value === null ? '' : `"${value.replaceAll('"', '""')}"`)).join(',')}\r\n`;
}

/** Compresses a part of a file, in a thread of its own. The parts one after the other are the file. */
const compressPart = (part: Uint8Array) =>
  promisify(deflateRaw)(part, { finishFlush: constants.Z_SYNC_FLUSH });

/** An empty block that is marked as the last one, which ends the parts of a file. */
const LAST_BLOCK = new Uint8Array([3, 0]);

/**
 * A ZIP file that is passed on while it is written, so that it is never whole in memory. `fflate`
 * writes the format. It could compress too, but on the main thread, where all requests would wait.
 */
class ZipWriter {
  private readonly zip: Zip;
  private readonly ready: Uint8Array[] = [];
  private failure: Error | null = null;
  private written = 0;

  constructor(private readonly sink: Sink) {
    this.zip = new Zip((error, chunk) => {
      this.failure ??= error;
      this.ready.push(chunk);
    });
  }

  async add(
    path: string,
    content: Iterable<string | Uint8Array> | AsyncIterable<string | Uint8Array>,
  ): Promise<{ bytes: number; sha256: string }> {
    const entry: ZipInputFile = { filename: path, compression: 8, crc: 0, size: 0 };
    this.zip.add(entry);
    const hash = createHash('sha256');
    let bytes = 0;
    for await (const part of content) {
      const chunk = typeof part === 'string' ? Buffer.from(part) : part;
      hash.update(chunk);
      entry.crc = crc32(chunk, entry.crc);
      bytes += chunk.length;
      entry.ondata?.(null, await compressPart(chunk), false);
      await this.passOn();
    }
    entry.size = bytes;
    entry.ondata?.(null, LAST_BLOCK, true);
    await this.passOn();
    return { bytes, sha256: hash.digest('hex') };
  }

  /** Returns how long the file is. */
  async end(): Promise<number> {
    this.zip.end();
    await this.passOn();
    return this.written;
  }

  private async passOn(): Promise<void> {
    for (const chunk of this.ready.splice(0)) {
      this.written += chunk.length;
      await this.sink(chunk);
    }
    if (this.failure) {
      throw this.failure;
    }
  }
}
