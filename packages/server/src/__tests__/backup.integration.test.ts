import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createYoga } from 'graphql-yoga';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { backupPlugin } from '../backup/backup-plugin.js';
import {
  BANK_LINES,
  FILE_COLUMNS,
  FOUND_BY,
  LEFT_OUT,
  listBackupTables,
  type BackupTable,
} from '../backup/tables.js';
import { writeBackup } from '../backup/write-backup.js';
import { DBProvider } from '../modules/app-providers/db.provider.js';
import { UserAccountsProvider } from '../modules/auth/providers/user-accounts.provider.js';
import { copyIn } from './helpers/copy-in.js';
import { TestDatabase } from './helpers/db-setup.js';
import { MadeUpRows } from './helpers/made-up-rows.js';
import { dropRlsRole, ensureRlsRole, RLS_TEST_ROLE } from './helpers/rls-role.js';
import {
  createSignInApp,
  deleteTestAccounts,
  newEmail,
  signInByEmail,
  signInEnv,
  TestBrowser,
  userIdOf,
  type SignInApp,
} from './helpers/sign-in-app.js';
import { qualifyTable, testDbConfig } from './helpers/test-db-config.js';
import { createTriggerlessPool } from './helpers/triggerless-pool.js';
import { unzip } from './helpers/unzip.js';

/** The backup of one business: what is in it, and who gets it. */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy({}, { has: () => true, get: (_, key) => (key === 'then' ? undefined : vi.fn()) }),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OURS = randomUUID();
const THEIRS = randomUUID();
const PAYSLIPS = Buffer.from('%PDF-1.7 made up');
const BYTE_ORDER_MARK = [0xef, 0xbb, 0xbf];

/** Named like secrets. Card companies send the last digits of a phone wallet's card with a purchase. */
const NO_SECRETS = [
  'cal_creditcard_transactions.token_ind',
  'cal_creditcard_transactions.token_number_part4',
  'max_creditcard_transactions.deal_data_card_token',
  'max_creditcard_transactions.deal_data_tdm_card_token',
];

let db: TestDatabase;
let triggerless: Pool;
let rows: MadeUpRows;
let tables: BackupTable[];
/** The tables that hold a made-up row of each business, and the bank's lines of each. */
const filled: string[] = [];
const bankLines: Record<string, { ours?: string; theirs?: string }> = {};
let payrollFileId: string;

const pool = () => db.getPool();
const query = async <T = Record<string, any>>(text: string, values: unknown[] = []) =>
  (await pool().query(text, values)).rows as T[];

type Files = Record<string, Buffer>;
type Rows = Record<string, string | null>[];

const filesIn = async (response: Response) => unzip(Buffer.from(await response.arrayBuffer()));

/** The rows of a table in a backup. */
function rowsOf(files: Files, path: string): Rows {
  const content = files[path];
  if (!content) {
    return [];
  }
  expect([...content.subarray(0, 3)]).toEqual(BYTE_ORDER_MARK);
  const [names, ...lines] = readCsv(content.toString('utf8', 3));
  return lines.map(values => Object.fromEntries(names.map((name, index) => [name, values[index]])));
}

/** Reads CSV as Postgres does: an empty field without quotes is null. */
function readCsv(text: string): (string | null)[][] {
  const lines: (string | null)[][] = [];
  let line: (string | null)[] = [];
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n)/gy;
  while (field.lastIndex < text.length) {
    const match = field.exec(text);
    if (!match) {
      throw new Error('This is not CSV');
    }
    line.push(match[1]?.replaceAll('""', '"') ?? (match[2] || null));
    if (match[3] !== ',') {
      lines.push(line);
      line = [];
    }
  }
  return lines;
}

/** Makes a backup without the server around it. */
async function makeBackup(
  businessId: string,
  { from = pool(), onBegin }: { from?: Pool; onBegin?: () => Promise<unknown> } = {},
) {
  const chunks: Uint8Array[] = [];
  const summary = await writeBackup(new DBProvider(from), {
    businessId,
    madeAt: new Date('2027-01-03T08:30:00Z'),
    sink: async chunk => {
      if (chunks.push(chunk) === 1) {
        await onBegin?.();
      }
    },
  });
  const zip = Buffer.concat(chunks);
  return { summary, zip, files: unzip(zip) };
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  triggerless = createTriggerlessPool();
  rows = await MadeUpRows.connect(triggerless);
  tables = await listBackupTables(pool() as unknown as PoolClient);

  for (const { name, columns } of tables) {
    if (!columns.includes('owner_id')) {
      continue;
    }
    const added = [
      await rows.tryAdd(name, { owner_id: OURS }),
      await rows.tryAdd(name, { owner_id: THEIRS }),
    ];
    if (added.every(Boolean)) {
      filled.push(name);
    }
  }
  for (const [table, { rawListColumn, key }] of Object.entries(BANK_LINES)) {
    bankLines[table] = {};
    for (const [whose, owner_id] of [
      ['ours', OURS],
      ['theirs', THEIRS],
    ] as const) {
      const line = await rows.add(table);
      bankLines[table][whose] = String(line[key]);
      const raw = await rows.add('transactions_raw_list', { [rawListColumn]: line[key] });
      await rows.add('transactions', { owner_id, source_id: raw.id });
    }
  }
  for (const [id, name] of [
    [OURS, 'גינת הזית בע"מ'],
    [THEIRS, 'Somebody else'],
  ]) {
    await rows.add('financial_entities', { id, name, type: 'business' });
    await rows.add('businesses', { id, owner_id: id, vat_number: '512345678' });
    await rows.add('businesses_admin', { id, owner_id: id });
  }
  const file = { kind: 'FORM_102', file_name: '../../etc/טופס 102.pdf', content: PAYSLIPS };
  payrollFileId = String((await rows.add('payroll_run_files', { owner_id: OURS, ...file })).id);
}, 60_000);

afterAll(async () => {
  const both = [OURS, THEIRS];
  const raw = `SELECT source_id FROM ${qualifyTable('transactions')} WHERE owner_id = ANY($1)`;
  await triggerless.query(
    `DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id IN (${raw})`,
    [both],
  );
  for (const [table, { key }] of Object.entries(BANK_LINES)) {
    const keys = Object.values(bankLines[table] ?? {});
    await triggerless.query(
      `DELETE FROM ${qualifyTable(table)} WHERE ${key}::text = ANY($1::text[])`,
      [keys],
    );
  }
  for (const { name, columns } of tables) {
    if (columns.includes('owner_id')) {
      const own = name === 'financial_entities' ? ' OR id = ANY($1)' : '';
      await triggerless.query(
        `DELETE FROM ${qualifyTable(name)} WHERE owner_id = ANY($1)${own}`,
        [both],
      );
    }
  }
  await triggerless.end();
  await db.close();
}, 60_000);

describe('which tables are in a backup', () => {
  it('has a decision about every table', async () => {
    const all = await query<{ name: string; has_owner: boolean }>(`
      SELECT t.relname AS name, EXISTS (
        SELECT 1 FROM pg_attribute c
        WHERE c.attrelid = t.oid AND c.attname = 'owner_id' AND NOT c.attisdropped
      ) AS has_owner
      FROM pg_class t
      WHERE t.relnamespace = 'accounter_schema'::regnamespace
        AND t.relkind IN ('r', 'p') AND NOT t.relispartition`);
    const leftOut = Object.values(LEFT_OUT).flat();
    const listed = [...leftOut, ...Object.keys(FOUND_BY), ...Object.keys(BANK_LINES)];

    const undecided = all.filter(({ name, has_owner }) => !has_owner && !listed.includes(name));
    expect(
      undecided.map(({ name }) => name),
      'These tables have no owner_id. Say in src/backup/tables.ts how a backup finds the rows of a business, or why it leaves them out.',
    ).toEqual([]);

    const gone = listed.filter(name => !all.some(table => table.name === name));
    expect(gone, 'These tables are in the lists of src/backup/tables.ts, and do not exist').toEqual(
      [],
    );
    expect(listed.filter((name, index) => listed.indexOf(name) !== index)).toEqual([]);
  });

  it('takes no secrets along', async () => {
    const looksSecret = /secret|token|password|passphrase|credential|encrypt|cipher|(api|private)_key/;
    const names = tables.flatMap(({ name, columns }) => columns.map(column => `${name}.${column}`));
    expect(
      names.filter(name => looksSecret.test(name) && !NO_SECRETS.includes(name)),
      'These columns look like secrets. If they are, leave their table out in src/backup/tables.ts. If not, add them to NO_SECRETS.',
    ).toEqual([]);
  });

  it('takes every file out of its table', async () => {
    const binary = await query<{ table_name: string; column_name: string }>(`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'accounter_schema' AND data_type = 'bytea'`);
    const inBackups = binary.filter(({ table_name }) =>
      tables.some(({ name }) => name === table_name),
    );
    expect(
      Object.fromEntries(inBackups.map(({ table_name, column_name }) => [table_name, column_name])),
      'Add a column with files to FILE_COLUMNS in src/backup/tables.ts.',
    ).toEqual(Object.fromEntries(Object.entries(FILE_COLUMNS).map(([t, { content }]) => [t, content])));
  });
});

describe('what a backup holds', () => {
  let made: Awaited<ReturnType<typeof makeBackup>>;

  beforeAll(async () => {
    made = await makeBackup(OURS);
  });

  it('has the rows of the business from every table, and no others', () => {
    const { files } = made;

    // The others have rules that made-up values do not meet.
    expect(filled.length).toBeGreaterThan(85);
    for (const table of filled) {
      const all = rowsOf(files, `tables/${table}.csv`);
      const ours = all.filter(row => row.owner_id === OURS || row.id === OURS);
      expect(ours.length, table).toBeGreaterThan(0);
      expect(ours, table).toHaveLength(all.length);
    }
    expect(Object.keys(files).filter(path => files[path].includes(THEIRS))).toEqual([]);
  });

  it('has the lines of each bank that transactions of the business were made from', () => {
    const { files } = made;

    for (const [table, { rawListColumn, key }] of Object.entries(BANK_LINES)) {
      const { ours } = bankLines[table];
      expect(rowsOf(files, `tables/${table}.csv`).map(row => row[key])).toEqual([ours]);
      const pointers = rowsOf(files, 'tables/transactions_raw_list.csv').map(
        row => row[rawListColumn],
      );
      expect(pointers.filter(Boolean)).toEqual([ours]);
    }
  });

  it('has the business itself, which has no owner', () => {
    const entities = rowsOf(made.files, 'tables/financial_entities.csv');
    expect(entities).toContainEqual(
      expect.objectContaining({ id: OURS, owner_id: null, name: 'גינת הזית בע"מ' }),
    );
  });

  it('tells an empty text from no value', async () => {
    const describe = async (user_description: string | null) =>
      (await rows.add('charges', { owner_id: OURS, user_description })).id;
    const ids = [await describe(''), await describe(null), await describe('"Yes", he\nsaid;\\.')];

    const { files } = await makeBackup(OURS);
    const charges = rowsOf(files, 'tables/charges.csv');
    const descriptions = ids.map(id => charges.find(charge => charge.id === id)?.user_description);
    expect(descriptions).toEqual(['', null, '"Yes", he\nsaid;\\.']);
  });

  it('marks what Excel would run as a formula, and nothing else', async () => {
    const formulas = ['=1+1', '+972-50-1234567', '-', '@SUM(A1)', '\t=1', '\r\n =1', '＝1', "'a'"];
    const harmless = ['-12.50', '+972501234567', '1,234.5', 'a=b', ' a', '"=1"', '0'];
    for (const user_description of [...formulas, ...harmless]) {
      await rows.add('charges', { owner_id: OURS, user_description });
    }
    const { id } = await rows.add('misc_expenses', { owner_id: OURS, amount: '-5.00' });

    const { files } = await makeBackup(OURS);
    const descriptions = rowsOf(files, 'tables/charges.csv').map(row => row.user_description);
    expect(descriptions).toEqual(expect.arrayContaining(formulas.map(text => `'${text}`)));
    expect(descriptions).toEqual(expect.arrayContaining(harmless));
    for (const text of formulas) {
      expect(descriptions).not.toContain(text);
    }
    const expense = rowsOf(files, 'tables/misc_expenses.csv').find(row => row.id === id);
    expect(expense?.amount).toBe('-5.00');
  });

  it('writes times as they were in Israel, with their offset', async () => {
    const add = async (created_at: string) =>
      (await rows.add('documents', { owner_id: OURS, created_at })).id;
    const ids = [await add('2026-01-15T10:00:00Z'), await add('2026-07-15T10:00:00Z')];

    const { files } = await makeBackup(OURS);
    const documents = rowsOf(files, 'tables/documents.csv');
    const times = ids.map(id => documents.find(document => document.id === id)?.created_at);
    expect(times).toEqual(['2026-01-15 12:00:00+02', '2026-07-15 13:00:00+03']);
  });

  it('loads back into Postgres as it was', async () => {
    const difficult = ['\\N', '\\.', 'a\r\nb', "it's \t, \"quoted\"", 'שלום', '🧾', ' spaces ', 'NULL', '=1+1', "'", "''a'"];
    for (const user_description of difficult) {
      await rows.add('charges', { owner_id: OURS, user_description });
    }
    await rows.add('misc_expenses', { owner_id: OURS, amount: '12345678901234.56' });
    const { files } = await makeBackup(OURS);

    const client = await pool().connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT set_config('app.current_business_id', $1, true), set_config('TimeZone', 'UTC', true)",
        [OURS],
      );
      for (const { name, columns, texts, rows: condition } of tables) {
        const content = files[`tables/${name}.csv`];
        if (!content) {
          continue;
        }
        const names = columns.map(column => `"${column}"`).join(', ');
        await client.query(
          `CREATE TEMP TABLE loaded ON COMMIT DROP AS
          SELECT ${names} FROM ${qualifyTable(name)} WITH NO DATA`,
        );
        await copyIn(client, 'COPY loaded FROM STDIN WITH (FORMAT csv, HEADER)', content);
        for (const text of texts) {
          await client.query(`UPDATE loaded SET "${text}" = substr("${text}", 2) WHERE "${text}" LIKE '''%'`);
        }
        const read = async (from: string) =>
          (await client.query(`SELECT t::text AS row FROM (${from}) t ORDER BY 1`)).rows;
        const original = await read(`SELECT ${names} FROM ${qualifyTable(name)} WHERE ${condition}`);
        expect(original.length, name).toBeGreaterThan(0);
        expect(await read('SELECT * FROM loaded'), name).toEqual(original);
        await client.query('DROP TABLE loaded');
      }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }, 30_000);

  it('reads tables that are longer than one portion', async () => {
    await triggerless.query(
      `INSERT INTO ${qualifyTable('tags')} (name, owner_id)
      SELECT 'Tag ' || n, $1 FROM generate_series(1, 2500) n`,
      [OURS],
    );
    const { files, summary } = await makeBackup(OURS);
    const names = rowsOf(files, 'tables/tags.csv').map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter(name => name?.startsWith('Tag '))).toHaveLength(2500);
    expect(summary.rows).toBeGreaterThan(2500);
  });

  it('has the files that Accounter keeps, under names that stay in their folder', () => {
    const { files, summary } = made;
    const paths = Object.keys(files).filter(path => path.startsWith('files/'));
    expect(paths).toContain(`files/payroll_run_files/${payrollFileId}/_.._etc_טופס 102.pdf`);
    expect(files[`files/payroll_run_files/${payrollFileId}/_.._etc_טופס 102.pdf`]).toEqual(PAYSLIPS);
    expect(summary.files).toBe(paths.length);

    const [row] = rowsOf(files, 'tables/payroll_run_files.csv').filter(
      ({ id }) => id === payrollFileId,
    );
    expect(row.file_name).toBe('../../etc/טופס 102.pdf');
    expect(row).not.toHaveProperty('content');
  });

  it('lists every table and file, with what to check it by', async () => {
    const { files, zip, summary } = made;
    const contents = rowsOf(files, 'contents.csv');

    const { 'contents.csv': _, 'README.txt': readMe, ...others } = files;
    expect(contents.filter(({ sha256 }) => sha256).map(({ file }) => file)).toEqual(
      Object.keys(others),
    );
    for (const { file, rows, bytes, sha256 } of contents) {
      const content = files[file!];
      if (!content) {
        expect({ file, rows, bytes, sha256 }).toEqual({ file, rows: '0', bytes: null, sha256: null });
        continue;
      }
      expect(content).toHaveLength(Number(bytes));
      expect(createHash('sha256').update(content).digest('hex')).toBe(sha256);
      if (rows) {
        expect(rowsOf(files, file!)).toHaveLength(Number(rows));
      }
    }
    expect(contents.filter(({ file }) => file?.startsWith('tables/'))).toHaveLength(tables.length);
    expect(summary.bytes).toBe(zip.length);

    const text = readMe.toString();
    expect(text).toContain('גינת הזית בע"מ');
    expect(text).toContain('512345678');
    expect(text).toContain('3 January 2027 at 10:30, Israel time');
    const [latest] = await query(
      `SELECT name FROM ${qualifyTable('migration')} ORDER BY date DESC, name DESC LIMIT 1`,
    );
    expect(text).toContain(latest.name);
  });

  it('is made of one moment, whatever is saved meanwhile', async () => {
    const later = randomUUID();
    const add = () => rows.add('transactions', { id: later, owner_id: OURS });
    const { files } = await makeBackup(OURS, { onBegin: add });
    const ids = (from: Files) => rowsOf(from, 'tables/transactions.csv').map(({ id }) => id);
    expect(ids(files)).not.toContain(later);
    expect(ids((await makeBackup(OURS)).files)).toContain(later);
  });

  it('holds the same when row-level security limits the login, as in production', async () => {
    const readable = tables.map(({ name }) => ({ table: name, privileges: 'SELECT' }));
    await ensureRlsRole(pool(), {
      grants: [...readable, { table: 'migration', privileges: 'SELECT' }],
    });
    const limitedPool = new Pool({ ...testDbConfig, options: `-c role=${RLS_TEST_ROLE}` });
    try {
      const limited = await makeBackup(OURS, { from: limitedPool });
      const { summary } = await makeBackup(OURS);
      expect(limited.summary).toEqual({ ...summary, bytes: expect.any(Number) });
    } finally {
      await limitedPool.end();
      await dropRlsRole(pool());
    }
  }, 30_000);
});

describe('POST /backup', () => {
  let app: SignInApp;

  beforeAll(async () => {
    app = await createSignInApp(pool());
  }, 60_000);

  afterAll(async () => {
    await deleteTestAccounts(pool());
  });

  /** A browser of somebody with this role in our business, or in none. */
  async function openPerson(role?: string): Promise<{ browser: TestBrowser; userId: string }> {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    const userId = await userIdOf(pool(), email);
    if (role) {
      await query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id) VALUES ($1, $2, $3)`,
        [userId, OURS, role],
      );
    }
    return { browser, userId };
  }

  const ask = (browser: TestBrowser, businessId = OURS) =>
    browser.request('/backup', { body: { businessId } });

  async function expectRefusal(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
  }

  it.each(['business_owner', 'accountant'])('gives it to the %s', async role => {
    const { browser, userId } = await openPerson(role);
    const response = await ask(browser);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-disposition')).toMatch(
      /^attachment; filename="accounter-backup-\d{4}-\d\d-\d\d\.zip"$/,
    );
    const files = await filesIn(response);
    expect(rowsOf(files, 'tables/charges.csv').length).toBeGreaterThan(0);

    const entries = await query(
      `SELECT business_id, ip_address FROM ${qualifyTable('audit_logs')}
      WHERE user_id = $1 AND action = 'BACKUP_DOWNLOADED'`,
      [userId],
    );
    expect(entries).toEqual([{ business_id: OURS, ip_address: browser.ipAddress }]);
  });

  it.each(['employee', 'scraper', 'demo_viewer'])('refuses the %s', async role => {
    const { browser } = await openPerson(role);
    await expectRefusal(await ask(browser), 403, 'NOT_ALLOWED');
  });

  it('refuses a business the person is not in', async () => {
    const { browser, userId } = await openPerson('business_owner');
    await expectRefusal(await ask(browser, THEIRS), 403, 'NOT_ALLOWED');
    const entries = await query(
      `SELECT 1 FROM ${qualifyTable('audit_logs')} WHERE user_id = $1 AND action = 'BACKUP_DOWNLOADED'`,
      [userId],
    );
    expect(entries).toEqual([]);
  });

  it('refuses whoever is not signed in, or asks from another site', async () => {
    await expectRefusal(await ask(app.openBrowser()), 401, 'SIGNED_OUT');

    const { browser } = await openPerson('business_owner');
    const elsewhere = app.openBrowser('https://elsewhere.example.com');
    for (const [key, cookie] of browser.cookies) {
      elsewhere.cookies.set(key, cookie);
    }
    await expectRefusal(await ask(elsewhere), 401, 'SIGNED_OUT');
  });

  it('refuses a program that acts for an owner', async () => {
    const { browser } = await openPerson('business_owner');
    const { data } = await browser.graphql(
      'mutation { createAccessToken(input: { name: "Script" }) { token } }',
    );
    const send = (path: string, body: object) =>
      app.fetch(`http://localhost:4000${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${data?.createAccessToken.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    // The token is good, for anything but this.
    const viewer = await send('/graphql', { query: '{ viewer { email } }' });
    expect(await viewer.json()).toMatchObject({ data: { viewer: { email: expect.any(String) } } });
    await expectRefusal(await send('/backup', { businessId: OURS }), 401, 'SIGNED_OUT');
  });

  it('refuses a request that names no business', async () => {
    const { browser } = await openPerson('business_owner');
    const response = await browser.request('/backup', { body: { businessId: 'all' } });
    await expectRefusal(response, 400, 'BAD_REQUEST');
  });

  it('makes one at a time', async () => {
    const { browser } = await openPerson('business_owner');
    const gate = Promise.withResolvers<void>();
    const transaction = DBProvider.prototype.transaction;
    const begin = vi.spyOn(DBProvider.prototype, 'transaction').mockImplementation(async function (
      this: DBProvider,
      ...args: Parameters<DBProvider['transaction']>
    ) {
      await gate.promise;
      return transaction.apply(this, args);
    } as DBProvider['transaction']);

    onTestFinished(() => begin.mockRestore());

    const first = ask(browser);
    await vi.waitFor(() => expect(begin).toHaveBeenCalled());
    await expectRefusal(await ask(browser), 429, 'BUSY');

    gate.resolve();
    const made = await first;
    expect(made.status).toBe(200);
    await made.arrayBuffer();
    const next = await ask(browser);
    expect(next.status).toBe(200);
    await next.arrayBuffer();
  });

  it.each([
    ['closes the connection', 60_000],
    ['takes nothing any more', 1000],
  ])('gives up on a reader who %s, and lets the next one through', async (how, maxWaitMs) => {
    // More than a connection takes in on its own, so that the server waits for its reader.
    const large = { kind: 'OTHER', file_name: 'large.bin', content: randomBytes(20_000_000) };
    const { id } = await rows.add('payroll_run_files', { owner_id: OURS, ...large });
    const limits = { maxWaitingBytes: 1, maxWaitMs };
    const plugin = backupPlugin(signInEnv, new DBProvider(pool()), limits);
    const server = createServer(createYoga({ logging: false, plugins: [plugin] }));
    await once(server.listen(0), 'listening');
    onTestFinished(async () => {
      server.closeAllConnections();
      server.close();
      await query(`DELETE FROM ${qualifyTable('payroll_run_files')} WHERE id = $1`, [id]);
    });

    const { browser } = await openPerson('business_owner');
    const { port } = server.address() as AddressInfo;
    const overHttp = new TestBrowser(fetch, undefined, `http://localhost:${port}`);
    for (const [key, cookie] of browser.cookies) {
      overHttp.cookies.set(key, cookie);
    }
    const left = await ask(overHttp);
    expect(left.status).toBe(200);
    await expectRefusal(await ask(overHttp), 429, 'BUSY');
    if (how === 'closes the connection') {
      await left.body?.cancel();
    }

    const next = await vi.waitUntil(
      async () => {
        const response = await ask(overHttp);
        return response.status === 200 && response;
      },
      { timeout: 10_000 },
    );
    const files = await filesIn(next);
    expect(files[`files/payroll_run_files/${id}/large.bin`]).toHaveLength(20_000_000);
  }, 30_000);

  it('says so when it cannot begin, and lets the next one through', async () => {
    const { browser } = await openPerson('business_owner');
    const begin = vi.spyOn(DBProvider.prototype, 'transaction');
    onTestFinished(() => begin.mockRestore());
    begin.mockRejectedValueOnce(new Error('no database'));
    await expectRefusal(await ask(browser), 503, 'UNAVAILABLE');

    const next = await ask(browser);
    expect(next.status).toBe(200);
    await next.arrayBuffer();
  });

  it('says so when it cannot tell who is asking', async () => {
    const { browser } = await openPerson('business_owner');
    const read = vi.spyOn(UserAccountsProvider.prototype, 'listMemberships');
    onTestFinished(() => read.mockRestore());
    read.mockRejectedValueOnce(new Error('no database'));
    await expectRefusal(await ask(browser), 503, 'UNAVAILABLE');
  });
});
