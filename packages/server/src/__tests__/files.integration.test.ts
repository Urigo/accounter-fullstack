import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request as httpRequest, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { promisify } from 'node:util';
import { createYoga } from 'graphql-yoga';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { FileLinks } from '../files/file-address.js';
import { filesPlugin } from '../files/files-plugin.js';
import { fileAccessOf, findFile } from '../files/find-file.js';
import { FolderStorage } from '../files/folder-storage.js';
import { openFile } from '../files/open-file.js';
import { receiveFile } from '../files/receive-file.js';
import { adminContextRow } from '../modules/admin-context/__tests__/admin-context-row.js';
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
  charges: 'owner_id',
  charge_tags: 'owner_id',
  tags: 'owner_id',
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

const openStored: typeof openFile = (env, file, page, options) =>
  openFile(env, file, page, {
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

async function listen(listener: RequestListener): Promise<{ server: Server; origin: string }> {
  const server = createServer(listener);
  await once(server.listen(0), 'listening');
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return { server, origin: `http://localhost:${(server.address() as AddressInfo).port}` };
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
    await rows.add('businesses_admin', { ...adminContextRow({ id }), id });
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
      etag: `"${file.id}-CLOUDINARY"`,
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
      etag: `"${file.id}-CLOUDINARY-2-1"`,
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

  /** The server in front of a storage that answers like this. */
  async function startServer(storage: RequestListener): Promise<string> {
    const { origin } = await listen(storage);
    const atStorage: typeof fetch = (address, init) =>
      fetch(new URL(new URL(String(address)).pathname, origin), init);
    const plugin = filesPlugin(signInEnv, new DBProvider(pool()), {
      open: (env, file, page, options) =>
        openFile(env, file, page, { ...options, fetchImpl: atStorage }),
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

describe('a server that keeps the files itself', () => {
  const PDF = '%PDF-1.7 made up';
  const PICTURE = Buffer.from('ffd8ffe0', 'hex');
  let folder: string;
  let keeping: SignInApp;
  let origin: string;
  let browser: TestBrowser;
  let userId: string;
  let drawings: string[];

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'accounter-files-'));
    onTestFinished(() => rm(folder, { recursive: true }));
    drawings = [];
    const pictures = await listen(async (req, res) => {
      drawings.push(`${req.url} of ${await buffer(req)}`);
      res.writeHead(200, { 'content-type': 'image/jpeg', 'x-page-count': '1' }).end(PICTURE);
    });
    const settings = {
      fileStorage: { folder },
      pagePicturesUrl: pictures.origin,
      // It still has the files from before.
      cloudinary: { name: 'demo', apiKey: 'made up', apiSecret: 'made up' },
    };
    keeping = await createSignInApp(pool(), settings);
    ({ origin } = await listen(keeping.listener));
    const person = await signIn({ [OURS]: 'business_owner' });
    userId = person.userId;
    browser = keeping.openBrowser();
    for (const [name, cookie] of person.browser.cookies) {
      browser.cookies.set(name, cookie);
    }
  });

  const TARGET = `mutation ($contentType: String!, $filePath: String) {
    createDocumentUploadTarget(contentType: $contentType, filePath: $filePath) {
      ... on DocumentUploadTarget { uploadUrl fields { name } fileUrl maxBytes curlCommand }
      ... on CommonError { message }
    }
  }`;
  /** What an assistant is given to send a file, with the address at which this server listens. */
  async function newTarget(contentType = 'application/pdf', filePath?: string) {
    const { data, errors } = await browser.graphql(TARGET, { contentType, filePath });
    expect(errors).toBeUndefined();
    const target = data!.createDocumentUploadTarget;
    const here = (text: string) => text.replace(API_URL, origin);
    return {
      ...target,
      uploadUrl: here(target.uploadUrl),
      curlCommand: here(target.curlCommand),
      fileId: target.fileUrl.split('/').pop() as string,
    };
  }

  const ATTACH = `mutation ($urls: [String!]!, $chargeId: UUID) {
    batchUploadDocumentsFromUrls(urls: $urls, chargeId: $chargeId) {
      ... on UploadDocumentSuccessfulResult { document { file image } }
      ... on CommonError { message }
    }
  }`;
  /** What comes of it when somebody attaches these addresses to a charge. */
  async function attach(...urls: string[]) {
    const charge = await rows.add('charges', { owner_id: OURS });
    const { data, errors } = await browser.graphql(ATTACH, { urls, chargeId: charge.id });
    expect(errors).toBeUndefined();
    return data?.batchUploadDocumentsFromUrls;
  }

  const send = async (address: string, file: Blob | string = new Blob([PDF]), name = 'a.pdf') => {
    const form = new FormData();
    if (typeof file === 'string') {
      form.set('file', file);
    } else {
      form.set('file', file, name);
    }
    const response = await fetch(address, { method: 'POST', body: form });
    expect(response.headers.get('cache-control')).toBe('no-store');
    return { status: response.status, body: await response.json() };
  };
  const filesOf = async () =>
    (await readdir(folder, { recursive: true, withFileTypes: true })).filter(f => f.isFile());
  const onTheList = async (fileId: string) =>
    (await pool().query(`SELECT * FROM ${qualifyTable('files')} WHERE id = $1`, [fileId])).rows;

  it('takes one from a shell, and a document gets it', async () => {
    const path = join(folder, 'Invoice "17".pdf');
    await writeFile(path, PDF);
    const target = await newTarget('application/pdf', path);
    expect(target).toMatchObject({ fields: [], maxBytes: 25 * 1024 * 1024 });
    const { stdout } = await promisify(execFile)('sh', ['-c', target.curlCommand]);
    expect(JSON.parse(stdout)).toEqual({ contentType: 'application/pdf', bytes: PDF.length });

    const storageKey = `${OURS}/${target.fileId}`;
    expect(await readFile(join(folder, storageKey), 'utf8')).toBe(PDF);
    expect(await onTheList(target.fileId)).toEqual([
      expect.objectContaining({
        owner_id: OURS,
        storage: 'OWN',
        storage_key: storageKey,
        name: 'Invoice "17".pdf',
        content_type: 'application/pdf',
        size_bytes: PDF.length,
        sha256: createHash('sha256').update(PDF).digest('hex'),
      }),
    ]);
    expect(linesOf('file-uploaded')).toEqual([
      expect.objectContaining({ fileId: target.fileId, businessId: OURS, userId, bytes: 16 }),
    ]);

    expect(await attach(target.fileUrl)).toEqual([
      { document: { file: target.fileUrl, image: `${target.fileUrl}/pages/1` } },
    ]);

    const opened = async (address: string) => {
      const response = await browser.request(address);
      expect(response.status).toBe(200);
      return [
        response.headers.get('content-type'),
        Buffer.from(await response.arrayBuffer()).toString('latin1'),
      ];
    };
    expect(await opened(target.fileUrl)).toEqual(['application/pdf', PDF]);
    // The file is not stored again, and its picture is drawn once.
    const picture = ['image/jpeg', PICTURE.toString('latin1')];
    expect(await opened(`${target.fileUrl}/pages/1`)).toEqual(picture);
    expect(await opened(`${target.fileUrl}/pages/1`)).toEqual(picture);
    expect(drawings).toEqual([`/pages/1 of ${PDF}`]);
    expect((await filesOf()).map(({ name }) => name).toSorted()).toEqual(
      ['1', 'Invoice "17".pdf', target.fileId].toSorted(),
    );
  }, 20_000);

  it('opens one that has moved here from Cloudinary anew, with the ending that it had there', async () => {
    const { cookie } = await signIn({ [OURS]: 'business_owner' });
    const file = await keep({ name: null });
    const before = await open(file.path, { cookie });
    await expectOpened(before, file);

    const key = `${OURS}/${file.id}`;
    await mkdir(join(folder, OURS), { recursive: true });
    await writeFile(join(folder, key), 'the table itself');
    await pool().query(
      `UPDATE ${qualifyTable('files')}
      SET storage = 'OWN', storage_key = $2, content_type = 'application/octet-stream',
        moved_from = replace(storage_key, '.pdf', '.xlsx')
      WHERE id = $1`,
      [file.id, key],
    );
    const headers = { cookie, 'if-none-match': before.headers.get('etag')! };
    const after = await keeping.fetch(new URL(file.path, API_URL).href, { method: 'GET', headers });
    expect(after.status).toBe(200);
    expect(await after.text()).toBe('the table itself');
    expect(after.headers.get('content-disposition')).toBe(
      `attachment; filename="${file.id}.xlsx"; filename*=UTF-8''${file.id}.xlsx`,
    );
  });

  it('attaches one that has moved here from Cloudinary by its address there, as it is', async () => {
    const address = `https://res.cloudinary.com/demo/image/upload/${OURS}/agent-uploads/${randomUUID()}.pdf`;
    const moved = { storage: 'OWN', content_type: 'application/pdf', moved_from: address };
    // Another business can have had the same file.
    await rows.add('files', { ...moved, owner_id: THEIRS, storage_key: `${THEIRS}/moved` });
    const storageKey = `${OURS}/${randomUUID()}`;
    await mkdir(join(folder, OURS), { recursive: true });
    await writeFile(join(folder, storageKey), PDF);
    const { id } = await rows.add('files', { ...moved, owner_id: OURS, storage_key: storageKey });

    const shown = `${API_URL}/files/${id}`;
    expect(await attach(address)).toEqual([{ document: { file: shown, image: `${shown}/pages/1` } }]);
    expect((await filesOf()).length).toBe(1);
    const { rows: again } = await pool().query(
      `SELECT id FROM ${qualifyTable('files')} WHERE storage_key = $1`,
      [address],
    );
    expect(again).toEqual([]);
  });

  it('is enough for a document that needs nothing but its file', async () => {
    const { uploadUrl, fileId } = await newTarget();
    expect((await send(uploadUrl)).status).toBe(201);
    const tag = await rows.add('tags', { name: 'Made up', owner_id: OURS });
    const chargeWith = async (document: object) => {
      const charge = await rows.add('charges', { owner_id: OURS, user_description: 'Made up' });
      await rows.add('charge_tags', { charge_id: charge.id, tag_id: tag.id, owner_id: OURS });
      await rows.add('documents', { ...document, type: 'OTHER', charge_id: charge.id, owner_id: OURS });
      return charge.id;
    };
    const complete = await chargeWith({ file_id: fileId });
    const incomplete = await chargeWith({});
    const { data, errors } = await browser.graphql(
      '{ chargesWithMissingRequiredInfo { nodes { id } } }',
    );
    expect(errors).toBeUndefined();
    const found = data!.chargesWithMissingRequiredInfo.nodes.map(({ id }: { id: string }) => id);
    expect(found).toContain(incomplete);
    expect(found).not.toContain(complete);
  });

  it('takes only one at an address, and keeps the first', async () => {
    const { uploadUrl, fileId } = await newTarget();
    expect((await send(uploadUrl)).status).toBe(201);
    expect(await send(uploadUrl, new Blob(['%PDF-another']))).toEqual({
      status: 409,
      body: { error: { message: expect.stringContaining('Another file was sent') } },
    });
    expect(await readFile(join(folder, OURS, fileId), 'utf8')).toBe(PDF);
    // The same one may come again, for a program that did not get the answer.
    expect(await send(uploadUrl)).toEqual({
      status: 201,
      body: { contentType: 'application/pdf', bytes: PDF.length },
    });
    expect(await onTheList(fileId)).toHaveLength(1);
  });

  it('puts one on the list that was stored before, when the database had trouble', async () => {
    const { uploadUrl, fileId } = await newTarget();
    const transaction = vi.spyOn(DBProvider.prototype, 'transaction');
    onTestFinished(() => transaction.mockRestore());
    transaction.mockRejectedValueOnce(new Error('the database is away'));
    expect((await send(uploadUrl)).status).toBe(503);
    expect(await onTheList(fileId)).toEqual([]);
    expect((await send(uploadUrl)).status).toBe(201);
    expect(await onTheList(fileId)).toHaveLength(1);
  });

  it('holds no more than one at a time for an address', async () => {
    const { uploadUrl } = await newTarget();
    const begun = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const original = FolderStorage.prototype.store;
    const store = vi.spyOn(FolderStorage.prototype, 'store');
    onTestFinished(() => store.mockRestore());
    store.mockImplementationOnce(async function (this: FolderStorage, ...args) {
      begun.resolve();
      await gate.promise;
      return original.apply(this, args);
    });
    const first = send(uploadUrl);
    await begun.promise;
    expect(await send(uploadUrl)).toEqual({
      status: 409,
      body: { error: { message: expect.stringContaining('is being sent') } },
    });
    gate.resolve();
    expect((await first).status).toBe(201);
    expect((await send(uploadUrl)).status).toBe(201);
  });

  it('takes only what the address was made for', async () => {
    const { uploadUrl } = await newTarget('image/png');
    for (const file of [PDF, '<script>alert(1)</script>']) {
      expect(await send(uploadUrl, new Blob([file], { type: 'image/png' }), 'a.png')).toEqual({
        status: 415,
        body: { error: { message: 'This is not a file of the type image/png.' } },
      });
    }
    expect(await filesOf()).toEqual([]);
  });

  it('takes a PDF that begins a little later, as viewers do', async () => {
    const pdfAfter = (bytes: number) => new Blob([new Uint8Array(bytes), PDF]);
    const { uploadUrl, fileId } = await newTarget();
    expect((await send(uploadUrl, pdfAfter(1024))).status).toBe(415);
    expect((await send(uploadUrl, pdfAfter(3))).status).toBe(201);
    expect(await onTheList(fileId)).toEqual([
      expect.objectContaining({ content_type: 'application/pdf', size_bytes: PDF.length + 3 }),
    ]);
  });

  it('takes a HEIC photo under either of its names', async () => {
    const photo = (brand: string) => new Blob([new Uint8Array([0, 0, 0, 24]), `ftyp${brand}`]);
    for (const brand of ['heic', 'mif1']) {
      const { uploadUrl } = await newTarget('image/heic');
      expect((await send(uploadUrl, photo(brand), 'a.heic')).status).toBe(201);
    }
  });

  it('takes nothing at an address that it did not make, or not any more', async () => {
    const { uploadUrl, fileUrl, fileId } = await newTarget();
    const other = await newTarget();
    const token = (purpose: 'link' | 'upload', minutes: number, contentType?: string) =>
      new FileLinks(signInEnv.credentialsEncryptionKey, purpose).tokenOf({
        fileId,
        businessId: OURS,
        userId,
        expiresAt: new Date(Date.now() + minutes * 60_000),
        contentType,
      });
    const here = fileUrl.replace(API_URL, origin);
    for (const address of [
      here,
      `${here}?upload=`,
      `${here}?upload=${token('upload', -1, 'application/pdf')}`,
      `${here}?upload=${token('upload', 5)}`,
      `${here}?upload=${token('link', 5, 'application/pdf')}`,
      `${here}?link=${token('link', 5)}`,
      `${here}?${new URL(other.uploadUrl).searchParams}`,
    ]) {
      expect(await send(address), address).toEqual({
        status: 403,
        body: { error: { message: expect.stringContaining('Ask for a new one') } },
      });
    }
    expect(await filesOf()).toEqual([]);
    // Nor does the address open anything for somebody who is not signed in.
    expect((await send(uploadUrl)).status).toBe(201);
    expect((await fetch(uploadUrl)).status).toBe(401);
  });

  it('reads nothing that is too large, or does not say how large it is', async () => {
    const { uploadUrl, maxBytes } = await newTarget();
    const statusFor = async (headers: Record<string, string>) => {
      const request = httpRequest(uploadUrl, { method: 'POST', headers });
      request.on('error', () => {});
      request.flushHeaders();
      const [response] = await once(request, 'response');
      request.destroy();
      return response.statusCode;
    };
    const type = { 'content-type': 'multipart/form-data; boundary=x' };
    expect(await statusFor({ ...type, 'transfer-encoding': 'chunked' })).toBe(411);
    expect(await statusFor({ ...type, 'content-length': String(maxBytes + 2 ** 20) })).toBe(413);
    // The form around a file adds a little, so the file itself is measured, too.
    const large = new Blob([PDF, new Uint8Array(maxBytes)]);
    expect(await send(uploadUrl, large)).toEqual({
      status: 413,
      body: { error: { message: `The file can be up to ${maxBytes} bytes.` } },
    });
    expect(await filesOf()).toEqual([]);
  });

  it('says what is missing', async () => {
    const { uploadUrl } = await newTarget();
    const wanted = {
      status: 400,
      body: { error: { message: expect.stringContaining('in a part named "file"') } },
    };
    expect(await send(uploadUrl, 'only text')).toEqual(wanted);
    expect(await send(uploadUrl, new Blob([]))).toEqual(wanted);
    const notAForm = await fetch(uploadUrl, { method: 'POST', body: PDF });
    expect(notAForm.status).toBe(400);
  });

  it('says so when a file could not be stored', async () => {
    const { uploadUrl, fileId } = await newTarget();
    const store = vi.spyOn(FolderStorage.prototype, 'store');
    onTestFinished(() => store.mockRestore());
    store.mockRejectedValueOnce(new Error('the disk is full'));
    expect(await send(uploadUrl)).toEqual({
      status: 503,
      body: { error: { message: expect.stringContaining('Send it again') } },
    });
    expect(linesOf('file-not-received')).toEqual([
      expect.objectContaining({
        level: 'error',
        fileId,
        businessId: OURS,
        error: expect.objectContaining({ message: 'the disk is full' }),
      }),
    ]);
    expect(linesOf('file-uploaded')).toEqual([]);
    expect(await onTheList(fileId)).toEqual([]);
  });

  it('takes none while Cloudinary gets the files', async () => {
    const { uploadUrl } = await newTarget();
    const other = await listen(app.listener);
    expect((await send(uploadUrl.replace(origin, other.origin))).status).toBe(403);
  });

  it('puts one on the list also when row-level security limits the login, as in production', async () => {
    await ensureRlsRole(pool(), {
      grants: [{ table: 'files', privileges: 'SELECT, INSERT, UPDATE' }],
    });
    const limitedPool = new Pool({ ...testDbConfig, options: `-c role=${RLS_TEST_ROLE}` });
    try {
      const { uploadUrl, fileId } = await newTarget();
      const form = new FormData();
      form.set('file', new Blob([PDF]), 'a.pdf');
      const content = await new Response(form).arrayBuffer();
      const headers = {
        'content-type': new Response(form).headers.get('content-type')!,
        'content-length': String(content.byteLength),
      };
      const boundary = Buffer.from(content).toString().split('\r\n')[0]!.slice(2);
      headers['content-type'] = `multipart/form-data; boundary=${boundary}`;
      const response = await receiveFile(
        { fileStorage: { folder } },
        new DBProvider(limitedPool),
        new FileLinks(signInEnv.credentialsEncryptionKey, 'upload'),
        new Request(uploadUrl, { method: 'POST', headers, body: content }),
        {},
        fileId,
      );
      expect(response.status).toBe(201);
      expect(await onTheList(fileId)).toHaveLength(1);
    } finally {
      await limitedPool.end();
      await dropRlsRole(pool());
    }
  }, 30_000);
});
