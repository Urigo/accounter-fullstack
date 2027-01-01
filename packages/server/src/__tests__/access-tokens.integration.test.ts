import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { cleanUpSignInData } from '../jobs/clean-up-sign-in-data.js';
import { TagsProvider } from '../modules/tags/providers/tags.provider.js';
import { TestDatabase } from './helpers/db-setup.js';
import {
  ageSessions,
  API_URL,
  createSignInApp,
  deleteTestAccounts,
  newEmail,
  signInByEmail,
  userIdOf,
  type GraphQLResult,
  type SignInApp,
  type TestBrowser,
} from './helpers/sign-in-app.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Tokens people make for their own programs: who can make one, what it opens, and when it stops.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy({}, { has: () => true, get: (_, key) => (key === 'then' ? undefined : vi.fn()) }),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The business `db.seedAdmin()` creates. */
const BUSINESS_ID = makeUUID('business', 'Admin Business');
const OTHER_BUSINESS_ID = makeUUID('business', 'access-tokens-other');
/** Of nobody: whether a call gets as far as looking for them is what matters here. */
const WORKER_ID = '00000000-0000-4000-8000-000000000001';

const CREATE = `mutation ($input: CreateAccessTokenInput!) {
  createAccessToken(input: $input) {
    token
    account { accessTokens { id name hint access businessIds createdAt expiresAt lastUsedAt } }
  }
}`;
const REVOKE = 'mutation ($id: ID!) { revokeAccessToken(id: $id) { accessTokens { id } } }';
const VIEWER = '{ viewer { email status } }';
const MEMBERSHIPS = '{ myMemberships { businessId } }';
/** A change that writes nothing when there is no such charge: only who may call it matters here. */
const CHANGE = `mutation {
  deleteCharge(chargeId: "00000000-0000-4000-8000-000000000000")
}`;

let db: TestDatabase;
let app: SignInApp;

const pool = () => db.getPool();

async function openMember(
  businessIds = [BUSINESS_ID],
): Promise<{ browser: TestBrowser; email: string; userId: string }> {
  const browser = app.openBrowser();
  const email = newEmail();
  await signInByEmail(app, browser, email);
  const userId = await userIdOf(pool(), email);
  for (const businessId of businessIds) {
    await pool().query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [userId, businessId],
    );
  }
  return { browser, email, userId };
}

async function createToken(browser: TestBrowser, input: Record<string, unknown> = {}) {
  const { data, errors } = await browser.graphql(CREATE, { input: { name: 'Script', ...input } });
  if (!data) {
    throw new Error(`No token: ${JSON.stringify(errors)}`);
  }
  const { token, account } = data.createAccessToken;
  return { token: token as string, listed: account.accessTokens[0] };
}

/** A call by a program: no browser, so no origin and no cookie. */
async function call(
  token: string,
  query: string,
): Promise<{ status: number; body: GraphQLResult }> {
  const response = await app.fetch(`${API_URL}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ query }),
  });
  return { status: response.status, body: (await response.json()) as GraphQLResult };
}

const codeOf = ({ body }: { body: GraphQLResult }) => body.errors?.[0].extensions?.code;

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await pool().query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type)
     VALUES ($1, 'Access tokens other', 'business') ON CONFLICT DO NOTHING`,
    [OTHER_BUSINESS_ID],
  );
  for (const table of ['businesses', 'businesses_admin']) {
    await pool().query(
      `INSERT INTO ${qualifyTable(table)} (id, owner_id) VALUES ($1, $1) ON CONFLICT DO NOTHING`,
      [OTHER_BUSINESS_ID],
    );
  }
  app = await createSignInApp(pool());
});

afterAll(async () => {
  await deleteTestAccounts(pool());
  for (const table of ['businesses_admin', 'businesses', 'financial_entities']) {
    await pool().query(`DELETE FROM ${qualifyTable(table)} WHERE id = $1`, [OTHER_BUSINESS_ID]);
  }
  await db.close();
  vi.restoreAllMocks();
});

describe('making an access token', () => {
  it('shows it once, stores only a hash, and by default allows only reading', async () => {
    const { browser, userId } = await openMember();
    const { token, listed } = await createToken(browser);
    expect(token).toMatch(/^acct_pat_[\w-]{43}$/);
    expect(listed).toEqual({
      id: expect.any(String),
      name: 'Script',
      hint: token.slice(-4),
      access: 'READ',
      businessIds: null,
      createdAt: expect.any(String),
      expiresAt: expect.any(String),
      lastUsedAt: null,
    });
    const days = (Date.parse(listed.expiresAt) - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeCloseTo(90, 1);

    const { rows } = await pool().query(
      `SELECT t::text AS token, a.details, a.action
       FROM ${qualifyTable('personal_access_tokens')} t
       JOIN ${qualifyTable('audit_logs')} a ON a.entity_id = t.id::text
       WHERE t.user_id = $1`,
      [userId],
    );
    expect(rows).toMatchObject([
      { action: 'ACCESS_TOKEN_CREATED', details: { name: 'Script', access: 'READ' } },
    ]);
    expect(JSON.stringify(rows)).not.toContain(token.slice('acct_pat_'.length));
  });

  it('needs a recent sign-in in a browser', async () => {
    const { browser, userId } = await openMember();
    const { token } = await createToken(browser, { access: 'READ_WRITE' });
    await ageSessions(pool(), userId, 16);
    const { errors } = await browser.graphql(CREATE, { input: { name: 'Later' } });
    expect(errors?.[0].extensions?.code).toBe('REAUTH_REQUIRED');

    expect(codeOf(await call(token, '{ myAccount { id } }'))).toBe('FORBIDDEN');
  });

  it.each([
    [{ name: ' ' }],
    [{ expiresInDays: 0 }],
    [{ expiresInDays: 366 }],
    [{ businessIds: [] }],
    [{ businessIds: [OTHER_BUSINESS_ID] }],
  ])('refuses %j', async input => {
    const { browser } = await openMember();
    const { errors } = await browser.graphql(CREATE, { input: { name: 'Script', ...input } });
    expect(errors?.[0].extensions?.code).toBe('BAD_USER_INPUT');
  });
});

describe('an access token', () => {
  it('acts as its owner', async () => {
    const { browser, email } = await openMember();
    const { token } = await createToken(browser);
    expect(await call(token, VIEWER)).toMatchObject({
      status: 200,
      body: { data: { viewer: { email, status: 'ACTIVE' } } },
    });
    const { data } = await browser.graphql('{ myAccount { accessTokens { lastUsedAt } } }');
    expect(data?.myAccount.accessTokens).toEqual([{ lastUsedAt: expect.any(String) }]);
  });

  it('changes something only when it was made for that', async () => {
    const { browser } = await openMember();
    const reading = await call((await createToken(browser)).token, CHANGE);
    expect(reading.body.errors?.[0].message).toMatch(/only for reading/);
    const { token } = await createToken(browser, { access: 'READ_WRITE' });
    const writing = await call(token, CHANGE);
    expect(JSON.stringify(writing.body)).not.toMatch(/only for reading|FORBIDDEN|UNAUTHENTICATED/);
  });

  it('that only reads changes nothing through a query that writes, either', async () => {
    const { browser } = await openMember();
    const name = `access-tokens-${randomUUID()}`;
    // What a query might come to do on the side: no query stores a tag.
    vi.spyOn(TagsProvider.prototype, 'getAllTags').mockImplementation(async function (
      this: TagsProvider,
    ) {
      await this.addNewTag({ name, parentId: null });
      return [];
    });
    const storedTags = async () => {
      const table = qualifyTable('tags');
      return (await pool().query(`SELECT id FROM ${table} WHERE name = $1`, [name])).rowCount;
    };
    try {
      const reading = await call((await createToken(browser)).token, '{ allTags { id } }');
      expect(reading.body.errors).toHaveLength(1);
      expect(await storedTags()).toBe(0);

      const { token } = await createToken(browser, { access: 'READ_WRITE' });
      expect((await call(token, '{ allTags { id } }')).body).toEqual({ data: { allTags: [] } });
      expect(await storedTags()).toBe(1);
    } finally {
      vi.mocked(TagsProvider.prototype.getAllTags).mockRestore();
      await pool().query(`DELETE FROM ${qualifyTable('tags')} WHERE name = $1`, [name]);
    }
  });

  it('that only reads can still send feedback about the API', async () => {
    const { browser } = await openMember();
    const { token } = await createToken(browser);
    const summary = `access-tokens-${randomUUID()}`;
    const { body } = await call(
      token,
      `mutation { submitAgentFeedback(input: { kind: BUG, summary: "${summary}" }) { summary } }`,
    );
    expect(body).toEqual({ data: { submitAgentFeedback: { summary } } });
    const { rowCount } = await pool().query(
      `DELETE FROM ${qualifyTable('agent_feedback')} WHERE summary = $1`,
      [summary],
    );
    expect(rowCount).toBe(1);
  });

  // Or whoever gets hold of a token could keep a way in after it is revoked.
  it.each([
    'createAccessToken(input: { name: "More" }) { token }',
    'createInvitation(email: "a@example.com", roleId: "accountant") { id }',
    `inviteEmployee(workerId: "${WORKER_ID}", email: "a@example.com") { worker { id } }`,
    `setUpWorkerSelfService(workerId: "${WORKER_ID}", email: "a@example.com") { worker { id } }`,
    `inviteExpenseEmployee(employeeId: "${WORKER_ID}", email: "a@example.com") { employee { id } }`,
    'generateApiKey(name: "Key", roleId: "scraper") { apiKey }',
    `changeBusinessUserRole(userId: "${WORKER_ID}", roleId: "business_owner") { id }`,
    `removeBusinessUser(userId: "${WORKER_ID}")`,
    'removeAuthenticatorApp { id }',
    'createRecoveryCodes { codes }',
  ])('cannot change who has access: %s', async field => {
    const { browser } = await openMember();
    const { token } = await createToken(browser, { access: 'READ_WRITE' });
    const { body } = await call(token, `mutation { ${field} }`);
    expect(body.errors).toMatchObject([
      {
        message: expect.stringContaining('Only a person who is signed in can do this.'),
        extensions: { code: 'FORBIDDEN' },
      },
    ]);
  });

  it('reaches the chosen businesses, and only while its owner belongs to them', async () => {
    const { browser, userId } = await openMember([BUSINESS_ID, OTHER_BUSINESS_ID]);
    const businessesOf = async (token: string) =>
      (await call(token, MEMBERSHIPS)).body.data?.myMemberships
        .map(({ businessId }: { businessId: string }) => businessId)
        .toSorted();
    const all = await createToken(browser);
    const one = await createToken(browser, { businessIds: [OTHER_BUSINESS_ID] });
    expect(await businessesOf(all.token)).toEqual([BUSINESS_ID, OTHER_BUSINESS_ID].toSorted());
    expect(await businessesOf(one.token)).toEqual([OTHER_BUSINESS_ID]);

    await pool().query(
      `DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1 AND business_id = $2`,
      [userId, OTHER_BUSINESS_ID],
    );
    expect(await businessesOf(all.token)).toEqual([BUSINESS_ID]);
    expect(codeOf(await call(one.token, MEMBERSHIPS))).toBe('FORBIDDEN');
  });

  it('does not make its bearer a super-admin, even when its owner is one', async () => {
    const { browser, userId } = await openMember();
    const { token } = await createToken(browser);
    await pool().query(
      `INSERT INTO ${qualifyTable('super_admins')} (user_id, note) VALUES ($1, 'test')`,
      [userId],
    );
    const IS_ADMIN = '{ viewer { isSuperAdmin } }';
    try {
      expect((await browser.graphql(IS_ADMIN)).data?.viewer.isSuperAdmin).toBe(true);
      expect((await call(token, IS_ADMIN)).body.data?.viewer.isSuperAdmin).toBe(false);
    } finally {
      await pool().query(`DELETE FROM ${qualifyTable('super_admins')} WHERE user_id = $1`, [
        userId,
      ]);
    }
  });

  it('stops at once when its owner revokes it, and nobody else can', async () => {
    const { browser, userId } = await openMember();
    const { token, listed } = await createToken(browser);
    const { browser: stranger } = await openMember();
    await stranger.graphql(REVOKE, { id: listed.id });
    expect((await call(token, VIEWER)).status).toBe(200);

    const { data } = await browser.graphql(REVOKE, { id: listed.id });
    expect(data?.revokeAccessToken.accessTokens).toEqual([]);
    const refused = await call(token, VIEWER);
    expect(refused.status).toBe(401);
    expect(codeOf(refused)).toBe('UNAUTHENTICATED');
    const { rows } = await pool().query(
      `SELECT details FROM ${qualifyTable('audit_logs')}
       WHERE user_id = $1 AND action = 'ACCESS_TOKEN_REVOKED'`,
      [userId],
    );
    expect(rows).toEqual([{ details: { name: 'Script' } }]);
  });

  it('stops when it expires, and is forgotten a while later', async () => {
    const { browser, userId } = await openMember();
    const { token } = await createToken(browser);
    const expireAgo = (interval: string) =>
      pool().query(
        `UPDATE ${qualifyTable('personal_access_tokens')}
         SET created_at = NOW() - INTERVAL '1 year', expires_at = NOW() - $2::interval
         WHERE user_id = $1`,
        [userId, interval],
      );
    const listed = async () =>
      (await browser.graphql('{ myAccount { accessTokens { name } } }')).data?.myAccount
        .accessTokens;

    await expireAgo('1 second');
    expect((await call(token, VIEWER)).status).toBe(401);
    await cleanUpSignInData(app.injector);
    expect(await listed()).toEqual([{ name: 'Script' }]);
    await expireAgo('91 days');
    await cleanUpSignInData(app.injector);
    expect(await listed()).toEqual([]);
  });

  it('is nothing when it is made up', async () => {
    expect((await call(`acct_pat_${'a'.repeat(43)}`, VIEWER)).status).toBe(401);
  });
});
