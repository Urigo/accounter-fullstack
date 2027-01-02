import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createYoga } from 'graphql-yoga';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { openAtCloudinary } from '../files/cloudinary-files.js';
import { FileLinks } from '../files/file-address.js';
import { filesPlugin } from '../files/files-plugin.js';
import { fileAccessOf, findFile } from '../files/find-file.js';
import { DBProvider } from '../modules/app-providers/db.provider.js';
import { UserAccountsProvider } from '../modules/auth/providers/user-accounts.provider.js';
import { setLogWriter } from '../observability/log.js';
import { TestDatabase } from './helpers/db-setup.js';
import { MadeUpRows } from './helpers/made-up-rows.js';
import { dropRlsRole, ensureRlsRole, RLS_TEST_ROLE } from './helpers/rls-role.js';
import {
  API_URL,
  APP_URL,
  createSignInApp,
  deleteTestAccounts,
  newEmail,
  signInByEmail,
  signInEnv,
  userIdOf,
  type SignInApp,
  type TestBrowser,
} from './helpers/sign-in-app.js';
import { qualifyTable, testDbConfig } from './helpers/test-db-config.js';
import { createTriggerlessPool } from './helpers/triggerless-pool.js';

/** The files that Accounter keeps: who may open which, and what they get. */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy({}, { has: () => true, get: (_, key) => (key === 'then' ? undefined : vi.fn()) }),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OURS = randomUUID();
const THEIRS = randomUUID();

/** Tables that a test adds rows to, and the column with the business. */
const TABLES = {
  documents: 'owner_id',
  employee_expenses: 'owner_id',
  files: 'owner_id',
  employees: 'owner_id',
  expense_employees: 'owner_id',
  invitations: 'business_id',
  api_keys: 'business_id',
};

let db: TestDatabase;
let triggerless: Pool;
let rows: MadeUpRows;
let app: SignInApp;
let lines: Record<string, unknown>[];

/** What the stand-in for Cloudinary answers, by address, and what it was asked for. */
const stored = new Map<string, () => Response>();
const asked: string[] = [];

const openStored: typeof openAtCloudinary = (key, page, options) =>
  openAtCloudinary(key, page, {
    ...options,
    fetchImpl: async address => {
      asked.push(String(address));
      return stored.get(String(address))?.() ?? new Response('no such file', { status: 404 });
    },
  });

const pool = () => db.getPool();
const linesOf = (msg: string) => lines.filter(line => line.msg === msg);

type Kept = { id: string; path: string; content: string; ownerId: string };

/** A file of a business, as the storage and the list have it. */
async function keep({
  ownerId = OURS,
  name = 'invoice.pdf',
  type = 'application/pdf',
}: { ownerId?: string; name?: string | null; type?: string } = {}): Promise<Kept> {
  const publicId = randomUUID();
  const at = (file: string) =>
    `https://res.cloudinary.com/demo/image/upload/${file}`.replace('<file>', publicId);
  const content = `the file ${publicId}`;
  const answer = (body: string, contentType: string) => () =>
    new Response(body, {
      headers: { 'content-type': contentType, 'content-length': String(body.length) },
    });
  stored.set(at('v1/<file>.pdf'), answer(content, type));
  stored.set(at('v1/<file>.jpg'), answer(`page 1 of ${publicId}`, 'image/jpeg'));
  stored.set(at('pg_2/v1/<file>.jpg'), answer(`page 2 of ${publicId}`, 'image/jpeg'));
  const row = await rows.add('files', {
    owner_id: ownerId,
    storage: 'CLOUDINARY',
    storage_key: at('v1/<file>.pdf'),
    name,
  });
  const id = String(row.id);
  return { id, path: `/files/${id}`, content, ownerId };
}

const cookiesOf = (browser: TestBrowser) =>
  [...browser.cookies.values()].map(({ name, value }) => `${name}=${value}`).join('; ');

/** Somebody who is signed in, with their role in each business. */
async function signIn(roles: Record<string, string> = {}) {
  const email = newEmail();
  const browser = app.openBrowser();
  await signInByEmail(app, browser, email);
  const userId = await userIdOf(pool(), email);
  for (const [businessId, role] of Object.entries(roles)) {
    await pool().query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id) VALUES ($1, $2, $3)`,
      [userId, businessId, role],
    );
  }
  return { userId, browser, cookie: cookiesOf(browser) };
}

/** Opens an address as a browser does for a picture on a page, or for a link: without `Origin`. */
const open = async (address: string, headers: Record<string, string> = {}): Promise<Response> =>
  app.fetch(new URL(address, API_URL).href, { method: 'GET', headers, redirect: 'manual' });

async function expectRefusal(response: Response, status: number, message: RegExp) {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.text()).toMatch(message);
}

const expectNotFound = (response: Response) =>
  expectRefusal(response, 404, /^There is no such file, or you may not open it\.\n\n[א-ת]/);
const expectSignedOut = (response: Response) =>
  expectRefusal(response, 401, /^Sign in to Accounter to open this file\.\n\n[א-ת]/);

async function expectOpened(response: Response, file: Kept) {
  expect({ status: response.status, body: await response.text() }).toEqual({
    status: 200,
    body: file.content,
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  triggerless = createTriggerlessPool();
  rows = await MadeUpRows.connect(triggerless);
  for (const id of [OURS, THEIRS]) {
    await rows.add('financial_entities', { id, name: 'Example', type: 'business' });
    await rows.add('businesses', { id, owner_id: id });
    await rows.add('businesses_admin', { id, owner_id: id });
  }
  app = await createSignInApp(pool(), {}, { openStored });
}, 60_000);

afterAll(async () => {
  await deleteTestAccounts(pool());
  const both = [OURS, THEIRS];
  for (const [table, column] of Object.entries(TABLES)) {
    await triggerless.query(`DELETE FROM ${qualifyTable(table)} WHERE ${column} = ANY($1)`, [both]);
  }
  for (const table of ['businesses_admin', 'businesses', 'financial_entities']) {
    await triggerless.query(`DELETE FROM ${qualifyTable(table)} WHERE id = ANY($1)`, [both]);
  }
  await triggerless.end();
  await db.close();
}, 60_000);

beforeEach(() => {
  asked.length = 0;
  lines = [];
  setLogWriter(line => void lines.push(JSON.parse(line)));
});
afterEach(() => setLogWriter());

describe('who may open a file', () => {
  it.each(['business_owner', 'accountant', 'demo_viewer'])(
    'the %s, who reads all the books of the business',
    async role => {
      const file = await keep();
      const { cookie, userId } = await signIn({ [OURS]: role });
      await expectOpened(await open(file.path, { cookie, 'cf-connecting-ip': '192.0.2.7' }), file);
      expect(linesOf('file-opened')).toEqual([
        expect.objectContaining({
          level: 'info',
          fileId: file.id,
          page: null,
          businessId: OURS,
          userId,
          via: 'access',
          ipAddress: '192.0.2.7',
        }),
      ]);
    },
  );

  it.each(['employee', 'scraper', 'gmail_listener'])('not the %s', async role => {
    const file = await keep();
    const { cookie, userId } = await signIn({ [OURS]: role });
    await expectNotFound(await open(file.path, { cookie }));
    await expectNotFound(await open(`${file.path}/pages/1`, { cookie }));
    expect(asked).toEqual([]);
    expect(linesOf('file-refused')).toHaveLength(2);
    expect(linesOf('file-refused')[0]).toMatchObject({ fileId: file.id, userId });
  });

  it('nobody of another business, who learns nothing of it', async () => {
    const file = await keep();
    const { cookie } = await signIn({ [THEIRS]: 'business_owner' });
    await expectNotFound(await open(file.path, { cookie }));
    await expectNotFound(await open(`/files/${randomUUID()}`, { cookie }));
    expect(asked).toEqual([]);
  });

  it('whoever reads the books of one business and works for the other: every file, and none', async () => {
    const [ours, theirs] = [await keep(), await keep({ ownerId: THEIRS })];
    const { cookie } = await signIn({ [OURS]: 'employee', [THEIRS]: 'accountant' });
    await expectOpened(await open(theirs.path, { cookie }), theirs);
    await expectNotFound(await open(ours.path, { cookie }));
  });

  it('not somebody who is signed in and belongs to no business', async () => {
    const file = await keep();
    const { cookie } = await signIn();
    await expectNotFound(await open(file.path, { cookie, 'sec-fetch-mode': 'navigate' }));
  });

  it('nobody any more once they left the business, also when their browser has the file', async () => {
    const file = await keep();
    const { cookie, userId } = await signIn({ [OURS]: 'accountant' });
    const first = await open(file.path, { cookie });
    const etag = first.headers.get('etag')!;
    await first.body?.cancel();
    await pool().query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      userId,
    ]);
    await expectNotFound(await open(file.path, { cookie, 'if-none-match': etag }));
  });

  describe('an employee', () => {
    const expense = (employeeId: unknown, fileId: string, status = 'DRAFT') =>
      rows.add('employee_expenses', {
        owner_id: OURS,
        employee_id: employeeId,
        receipt_file_id: fileId,
        status,
        ...(status === 'REJECTED' ? { rejection_reason: 'made up' } : {}),
      });
    const invitationOf = async (userId: string, accepted = true) =>
      (
        await rows.add('invitations', {
          business_id: OURS,
          user_id: userId,
          accepted_at: accepted ? new Date() : null,
        })
      ).id;

    /** The ways in which the business knows which employee somebody is. */
    const KNOWN_BY: Record<string, (employeeId: string, userId: string) => Promise<unknown>> = {
      'the payroll': (business_id, user_id) =>
        rows.add('employees', { business_id, owner_id: OURS, user_id }),
      'an invitation from the payroll': async (business_id, userId) =>
        rows.add('employees', {
          business_id,
          owner_id: OURS,
          invitation_id: await invitationOf(userId),
        }),
      'their expenses': (employee_id, user_id) =>
        rows.add('expense_employees', { employee_id, owner_id: OURS, user_id }),
      'an invitation to their expenses': async (employee_id, userId) =>
        rows.add('expense_employees', {
          employee_id,
          owner_id: OURS,
          invitation_id: await invitationOf(userId),
        }),
    };

    it.each(Object.entries(KNOWN_BY))(
      'whom the business knows by %s opens their own receipts',
      async (_, link) => {
        const { cookie, userId } = await signIn({ [OURS]: 'employee' });
        const employeeId = randomUUID();
        await link(employeeId, userId);
        const [own, colleagues, document] = [await keep(), await keep(), await keep()];
        await expense(employeeId, own.id);
        await expense(randomUUID(), colleagues.id, 'SUBMITTED');

        await expectOpened(await open(own.path, { cookie }), own);
        expect((await open(`${own.path}/pages/1`, { cookie })).status).toBe(200);
        await expectNotFound(await open(colleagues.path, { cookie }));
        await expectNotFound(await open(document.path, { cookie }));
      },
    );

    it('is nobody yet while their invitation waits', async () => {
      const { cookie, userId } = await signIn({ [OURS]: 'employee' });
      const employeeId = randomUUID();
      await rows.add('employees', {
        business_id: employeeId,
        owner_id: OURS,
        invitation_id: await invitationOf(userId, false),
      });
      const own = await keep();
      await expense(employeeId, own.id);
      await expectNotFound(await open(own.path, { cookie }));
    });

    it('is nobody any more once they left for another business', async () => {
      const { cookie, userId } = await signIn({ [THEIRS]: 'employee' });
      const employeeId = randomUUID();
      await rows.add('employees', { business_id: employeeId, owner_id: OURS, user_id: userId });
      const own = await keep();
      await expense(employeeId, own.id);
      await expectNotFound(await open(own.path, { cookie }));
    });

    it('opens what their team sent in, while it waits for a decision', async () => {
      const { cookie, userId } = await signIn({ [OURS]: 'employee' });
      const [managerId, teamMember] = [randomUUID(), randomUUID()];
      await rows.add('expense_employees', {
        employee_id: managerId,
        owner_id: OURS,
        user_id: userId,
      });
      await rows.add('expense_employees', {
        employee_id: teamMember,
        owner_id: OURS,
        manager_id: managerId,
      });
      const waiting = await keep();
      await expense(teamMember, waiting.id, 'SUBMITTED');
      await expectOpened(await open(waiting.path, { cookie }), waiting);

      for (const status of ['DRAFT', 'REJECTED', 'APPROVED', 'PAID']) {
        const other = await keep();
        await expense(teamMember, other.id, status);
        await expectNotFound(await open(other.path, { cookie }));
      }
    });
  });

  it('finds the same when row-level security limits the login, as in production', async () => {
    const [ours, theirs, receipt] = [await keep(), await keep({ ownerId: THEIRS }), await keep()];
    const [ownerId, employeeUser, employeeId] = [randomUUID(), randomUUID(), randomUUID()];
    await rows.add('employees', { business_id: employeeId, owner_id: OURS, user_id: employeeUser });
    await rows.add('employee_expenses', {
      owner_id: OURS,
      employee_id: employeeId,
      receipt_file_id: receipt.id,
    });
    const readable = [
      'files',
      'employees',
      'invitations',
      'expense_employees',
      'employee_expenses',
    ].map(table => ({ table, privileges: 'SELECT' }));
    await ensureRlsRole(pool(), { grants: readable });
    const limitedPool = new Pool({ ...testDbConfig, options: `-c role=${RLS_TEST_ROLE}` });
    try {
      const find = async (file: Kept, userId: string, roles: Record<string, string>) => {
        const memberships = Object.entries(roles).map(([businessId, roleId]) => ({
          businessId,
          roleId,
        }));
        const found = await findFile(
          new DBProvider(limitedPool),
          file.id,
          fileAccessOf(userId, memberships),
        );
        return found?.id ?? null;
      };
      expect(await find(ours, ownerId, { [OURS]: 'business_owner' })).toBe(ours.id);
      expect(await find(theirs, ownerId, { [OURS]: 'business_owner' })).toBeNull();
      const both = { [OURS]: 'business_owner', [THEIRS]: 'accountant' };
      expect(await find(theirs, ownerId, both)).toBe(theirs.id);
      expect(await find(receipt, employeeUser, { [OURS]: 'employee' })).toBe(receipt.id);
      expect(await find(ours, employeeUser, { [OURS]: 'employee' })).toBeNull();
      expect(await find(ours, ownerId, {})).toBeNull();
    } finally {
      await limitedPool.end();
      await dropRlsRole(pool());
    }
  }, 30_000);
});

describe('how somebody shows who they are', () => {
  let file: Kept;
  beforeAll(async () => {
    file = await keep();
  });

  it('not at all', async () => {
    await expectSignedOut(await open(file.path));
    await expectSignedOut(await open(`${file.path}/pages/1`));
    expect(asked).toEqual([]);
  });

  it('by signing in first, when they open the address by itself', async () => {
    const response = await open(file.path, { 'sec-fetch-mode': 'navigate' });
    expect(response.status).toBe(303);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const to = new URL(response.headers.get('location')!);
    expect(to.origin + to.pathname).toBe(`${APP_URL}/login`);
    expect(Object.fromEntries(to.searchParams)).toEqual({ reauth: '1', returnTo: file.path });
  });

  it('by their session, from a page of the web app or from none', async () => {
    const { cookie } = await signIn({ [OURS]: 'business_owner' });
    await expectOpened(await open(file.path, { cookie, origin: APP_URL }), file);
    await expectOpened(await open(file.path, { cookie }), file);
  });

  it('not by their session from a page of another site', async () => {
    const { cookie } = await signIn({ [OURS]: 'business_owner' });
    const origin = 'https://elsewhere.example.com';
    await expectSignedOut(await open(file.path, { cookie, origin }));
  });

  it('not by a session that ended', async () => {
    const { browser, cookie } = await signIn({ [OURS]: 'business_owner' });
    await browser.post('/auth/sign-out');
    await expectSignedOut(await open(file.path, { cookie }));
  });

  it('by an access token, as far as that reaches', async () => {
    const { browser } = await signIn({ [OURS]: 'business_owner', [THEIRS]: 'business_owner' });
    const tokenFor = async (...businessIds: string[]) => {
      const { data } = await browser.graphql(
        `mutation ($businessIds: [ID!]) {
          createAccessToken(input: { name: "Script", businessIds: $businessIds }) { token }
        }`,
        { businessIds },
      );
      return { authorization: `Bearer ${data?.createAccessToken.token}` };
    };
    await expectOpened(await open(file.path, await tokenFor(OURS)), file);
    await expectNotFound(await open(file.path, await tokenFor(THEIRS)));
    await expectSignedOut(await open(file.path, { authorization: 'Bearer acct_pat_made_up' }));
  });

  it('by a link that was made for this file', async () => {
    const userId = randomUUID();
    const links = new FileLinks(signInEnv.credentialsEncryptionKey);
    const linkTo = (kept: Kept, minutes: number, businessId = kept.ownerId) => {
      const expiresAt = new Date(Date.now() + minutes * 60_000);
      return links.tokenOf({ fileId: kept.id, businessId, userId, expiresAt });
    };
    const link = linkTo(file, 5);
    await expectOpened(await open(`${file.path}?link=${link}`), file);
    expect(linesOf('file-opened')).toEqual([
      expect.objectContaining({ fileId: file.id, userId, businessId: OURS, via: 'link' }),
    ]);
    expect((await open(`${file.path}/pages/2?link=${link}`)).status).toBe(200);

    const other = await keep();
    await expectSignedOut(await open(`${other.path}?link=${link}`));
    await expectSignedOut(await open(`${file.path}?link=${linkTo(file, -1)}`));
    await expectNotFound(await open(`${file.path}?link=${linkTo(file, 5, THEIRS)}`));

    // An old link in a page does not get in the way of whoever is signed in.
    const { cookie } = await signIn({ [OURS]: 'accountant' });
    await expectOpened(await open(`${file.path}?link=${linkTo(file, -1)}`, { cookie }), file);
  });

  it('not as far as can be told when the database does not answer', async () => {
    const { cookie } = await signIn({ [OURS]: 'business_owner' });
    const read = vi.spyOn(UserAccountsProvider.prototype, 'listMemberships');
    onTestFinished(() => read.mockRestore());
    read.mockRejectedValueOnce(new Error('no database'));
    await expectRefusal(
      await open(file.path, { cookie, 'sec-fetch-mode': 'navigate' }),
      503,
      /Try again in a minute/,
    );
  });
});

describe('what they get', () => {
  let cookie: string;
  beforeAll(async () => {
    ({ cookie } = await signIn({ [OURS]: 'business_owner' }));
  });

  it('the file, to look at in the browser', async () => {
    const file = await keep({ name: 'Invoice 17.pdf' });
    const response = await open(file.path, { cookie });
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'cache-control': 'private, no-cache',
      'content-disposition': `inline; filename="${file.id}.pdf"; filename*=UTF-8''Invoice%2017.pdf`,
      'content-length': String(file.content.length),
      'content-type': 'application/pdf',
      'cross-origin-resource-policy': 'same-site',
      etag: `"${file.id}"`,
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    });
    await expectOpened(response, file);
  });

  it('a picture of one page', async () => {
    const file = await keep({ name: 'Invoice 17.pdf' });
    const response = await open(`${file.path}/pages/2`, { cookie });
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-disposition': `inline; filename="${file.id}-2.jpg"; filename*=UTF-8''Invoice%2017-2.jpg`,
      'content-type': 'image/jpeg',
      etag: `"${file.id}-2"`,
    });
    expect(await response.text()).toMatch(/^page 2 of /);
  });

  it('nothing for a page that the file does not have', async () => {
    const file = await keep();
    await expectNotFound(await open(`${file.path}/pages/3`, { cookie }));
    expect(linesOf('file-missing')).toEqual([]);
  });

  it.each([
    ['חשבונית מס 17.pdf', '%D7%97%D7%A9%D7%91%D7%95%D7%A0%D7%99%D7%AA%20%D7%9E%D7%A1%2017.pdf'],
    [`it's (1)*.pdf`, 'it%27s%20%281%29%2A.pdf'],
    ['two\r\nlines.pdf', 'two%0D%0Alines.pdf'],
    ['../.curlrc', '..%2F.curlrc.pdf'],
    ['a"; filename="b.exe', 'a%22%3B%20filename%3D%22b.exe.pdf'],
    ['invoice.hta', 'invoice.hta.pdf'],
    ['photo.jpeg', 'photo.pdf'],
    ['a.p"; filename="b', 'a.p%22%3B%20filename%3D%22b.pdf'],
    ['document', 'document.pdf'],
    ['Invoice no. 17', 'Invoice%20no.%2017.pdf'],
  ])('a file under its own name, and its id for a program: %j', async (name, written) => {
    const file = await keep({ name });
    const response = await open(file.path, { cookie });
    expect(response.headers.get('content-disposition')).toBe(
      `inline; filename="${file.id}.pdf"; filename*=UTF-8''${written}`,
    );
    await response.body?.cancel();
  });

  it.each([
    ['invoice.exe', 'invoice.exe.pdf', '.pdf'],
    ['table.xlsx', 'table.xlsx', '.xlsx'],
    ['LIST.CSV', 'LIST.CSV', '.CSV'],
  ])('a download with the ending of a document: %j', async (name, written, ending) => {
    // The stand-in keeps every file as `.pdf`, which is then the ending when the name has none.
    const file = await keep({ name, type: 'application/octet-stream' });
    const response = await open(file.path, { cookie });
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="${file.id}${ending}"; filename*=UTF-8''${written}`,
    );
    await response.body?.cancel();
  });

  it('a file that came without a name under its id', async () => {
    const file = await keep({ name: null });
    const names = [];
    for (const path of [file.path, `${file.path}/pages/1`]) {
      const response = await open(path, { cookie });
      names.push(response.headers.get('content-disposition'));
      await response.body?.cancel();
    }
    expect(names).toEqual([
      `inline; filename="${file.id}.pdf"; filename*=UTF-8''${file.id}.pdf`,
      `inline; filename="${file.id}-1.jpg"; filename*=UTF-8''${file.id}-1.jpg`,
    ]);
  });

  it.each(['text/html', 'image/svg+xml', 'application/xml', 'text/csv', ''])(
    'only a download of what a browser might run: %j',
    async type => {
      const response = await open((await keep({ type })).path, { cookie });
      expect(response.headers.get('content-type')).toBe('application/octet-stream');
      expect(response.headers.get('content-disposition')).toMatch(/^attachment; /);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      await response.body?.cancel();
    },
  );

  it('no second copy of what their browser has', async () => {
    const file = await keep();
    const first = await open(`${file.path}/pages/1`, { cookie });
    const etag = first.headers.get('etag')!;
    await first.body?.cancel();
    expect(asked).toHaveLength(1);

    const again = await open(`${file.path}/pages/1`, { cookie, 'if-none-match': `W/${etag}` });
    expect(again.status).toBe(304);
    expect(again.headers.get('etag')).toBe(etag);
    expect(await again.text()).toBe('');
    expect(asked).toHaveLength(1);
    expect(linesOf('file-opened')).toHaveLength(2);

    // The file is another thing than a picture of its page.
    await expectOpened(await open(file.path, { cookie, 'if-none-match': etag }), file);
  });

  it('a word that it did not work when the storage has trouble', async () => {
    const file = await keep();
    const { rows: found } = await pool().query(
      `SELECT storage_key FROM ${qualifyTable('files')} WHERE id = $1`,
      [file.id],
    );
    stored.set(found[0].storage_key, () => new Response('later', { status: 500 }));
    await expectRefusal(await open(file.path, { cookie }), 503, /Try again in a minute/);
    expect(linesOf('file-not-opened')).toEqual([
      expect.objectContaining({
        level: 'error',
        fileId: file.id,
        error: expect.objectContaining({ message: 'The file storage answered 500' }),
      }),
    ]);
    expect(linesOf('file-opened')).toEqual([]);
  });

  it('a line in the log when the storage lost a file', async () => {
    const file = await keep();
    stored.clear();
    await expectNotFound(await open(file.path, { cookie }));
    expect(linesOf('file-missing')).toEqual([
      expect.objectContaining({ level: 'error', fileId: file.id, businessId: OURS }),
    ]);
  });
});

describe('over a real connection', () => {
  let cookie: string;
  beforeAll(async () => {
    ({ cookie } = await signIn({ [OURS]: 'business_owner' }));
  });

  async function listen(listener: RequestListener): Promise<{ server: Server; origin: string }> {
    const server = createServer(listener);
    await once(server.listen(0), 'listening');
    onTestFinished(() => {
      server.closeAllConnections();
      server.close();
    });
    return { server, origin: `http://localhost:${(server.address() as AddressInfo).port}` };
  }

  /** The server in front of a storage that answers like this. */
  async function startServer(storage: RequestListener): Promise<string> {
    const { origin } = await listen(storage);
    const atStorage: typeof fetch = (address, init) =>
      fetch(new URL(new URL(String(address)).pathname, origin), init);
    const plugin = filesPlugin(signInEnv, new DBProvider(pool()), {
      open: (key, page, options) =>
        openAtCloudinary(key, page, { ...options, fetchImpl: atStorage }),
    });
    return (await listen(createYoga({ logging: false, plugins: [plugin] }))).origin;
  }

  const PART = Buffer.alloc(64 * 1024, 'x');

  it('sends a large file whole', async () => {
    const parts = 200;
    const server = await startServer(async (_, res) => {
      res.writeHead(200, {
        'content-type': 'application/pdf',
        'content-length': PART.length * parts,
      });
      for (let sent = 0; sent < parts; sent++) {
        if (!res.write(PART)) {
          await once(res, 'drain');
        }
      }
      res.end();
    });
    const response = await fetch(server + (await keep()).path, { headers: { cookie } });
    expect(response.status).toBe(200);
    expect((await response.arrayBuffer()).byteLength).toBe(PART.length * parts);
  });

  it('asks the storage for no more once the reader is gone, and goes on for others', async () => {
    const gone = Promise.withResolvers<void>();
    let endless = true;
    const server = await startServer((_, res) => {
      res.writeHead(200, { 'content-type': 'application/pdf' });
      if (!endless) {
        res.end('whole');
        return;
      }
      const timer = setInterval(() => res.write(PART), 5);
      res.on('close', () => {
        clearInterval(timer);
        gone.resolve();
      });
    });
    const { path } = await keep();
    const leaving = new AbortController();
    const response = await fetch(server + path, { headers: { cookie }, signal: leaving.signal });
    await response.body!.getReader().read();
    leaving.abort();
    await gone.promise;

    endless = false;
    const next = await fetch(server + path, { headers: { cookie } });
    expect(await next.text()).toBe('whole');
    expect(linesOf('file-not-opened')).toEqual([]);
  });

  it.each([
    ['said how large the file is', { 'content-length': '1000' }],
    ['did not say', {}],
  ])(
    'never passes off a part as the whole file, when the storage %s',
    async (_, size) => {
      let breaksOff = true;
      const server = await startServer((_, res) => {
        res.writeHead(200, { 'content-type': 'application/pdf', ...(breaksOff ? size : {}) });
        if (!breaksOff) {
          res.end('whole');
          return;
        }
        res.write('a part');
        setTimeout(() => res.destroy(), 50);
      });
      const { path } = await keep();
      const response = await fetch(server + path, { headers: { cookie } });
      await expect(response.text()).rejects.toThrow();

      breaksOff = false;
      const next = await fetch(server + path, { headers: { cookie } });
      expect(await next.text()).toBe('whole');
    },
  );
});

describe('the addresses in the API', () => {
  const DOCUMENT = `query ($documentId: UUID!) {
    documentById(documentId: $documentId) { file image }
  }`;
  const LINK = `query ($documentId: UUID!) {
    documentFileLink(documentId: $documentId) { url expiresAt }
  }`;
  const addDocument = async (values: Record<string, unknown>) =>
    String((await rows.add('documents', { owner_id: OURS, ...values })).id);

  it('open the file and its first page for whoever reads them', async () => {
    const file = await keep();
    const documentId = await addDocument({ file_id: file.id, file_url: 'http://res.cloudinary.com/x' });
    const { browser, cookie } = await signIn({ [OURS]: 'accountant' });
    const { data } = await browser.graphql(DOCUMENT, { documentId });
    expect(data?.documentById).toEqual({
      file: `${API_URL}${file.path}`,
      image: `${API_URL}${file.path}/pages/1`,
    });
    await expectOpened(await open(data?.documentById.file, { cookie }), file);
    const picture = await open(data?.documentById.image, { cookie });
    expect(await picture.text()).toMatch(/^page 1 of /);
  });

  it('come with a link that needs no signing in, for ten minutes', async () => {
    const file = await keep();
    const documentId = await addDocument({ file_id: file.id });
    const { browser, userId } = await signIn({ [OURS]: 'accountant' });
    const { data } = await browser.graphql(LINK, { documentId });
    const { url, expiresAt } = data?.documentFileLink;
    const minutes = (Date.parse(expiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9);
    expect(minutes).toBeLessThanOrEqual(10);
    await expectOpened(await open(url), file);
    expect(linesOf('file-link-made')).toEqual([
      expect.objectContaining({
        fileId: file.id,
        businessId: OURS,
        userId,
        ipAddress: browser.ipAddress,
      }),
    ]);
  });

  it.each(['employee', 'scraper'])('give no link to anybody else: %s', async role => {
    const file = await keep();
    const documentId = await addDocument({ file_id: file.id });
    const { browser } = await signIn({ [OURS]: role });
    expect(await browser.graphql(LINK, { documentId })).toMatchObject({
      data: { documentFileLink: null },
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
    expect(linesOf('file-link-made')).toEqual([]);
  });

  it.each(['employee', 'scraper'])('show pages to nobody who does not read the books: %s', async role => {
    const documentId = await addDocument({ file_id: (await keep()).id });
    const pages = `query ($documentId: UUID!) {
      documentFilePages(documentId: $documentId) { nextPage }
    }`;
    const { browser } = await signIn({ [OURS]: role });
    expect(await browser.graphql(pages, { documentId })).toMatchObject({
      data: { documentFilePages: null },
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
  });

  it('say so when there is no file to link to', async () => {
    const { browser } = await signIn({ [OURS]: 'business_owner' });
    const messageFor = async (values: Record<string, unknown>) =>
      (await browser.graphql(LINK, { documentId: await addDocument(values) })).errors?.[0].message;
    expect(await messageFor({})).toBe('This document has no file.');
    expect(await messageFor({ file_url: 'https://files.example.com/a.pdf' })).toMatch(
      /^This document's file is not in Accounter's file storage/,
    );
  });
});
