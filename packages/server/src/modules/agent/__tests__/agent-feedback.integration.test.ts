import { createHash } from 'node:crypto';
import { Kind, type EnumTypeDefinitionNode } from 'graphql';
import { createYoga } from 'graphql-yoga';
import { Pool } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { dropRlsRole, ensureRlsRole, RLS_TEST_ROLE } from '../../../__tests__/helpers/rls-role.js';
import { ensureUserAccount } from '../../../__tests__/helpers/seed-helpers.js';
import { qualifyTable, testDbConfig } from '../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../environment.js';
import { createGraphQLApp } from '../../../modules-app.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';
import { pgTypeParsers } from '../../../shared/helpers/pg-type-parsers.js';
import type { AuthContext } from '../../../shared/types/auth.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { AgentFeedbackProvider } from '../providers/agent-feedback.provider.js';
import agentTypeDefs from '../typeDefs/agent.graphql.js';

/**
 * Agent feedback end to end, against a real database:
 *
 * - The three root fields through the real application (`createGraphQLApp`), as a signed-in user,
 *   an API key and a super admin. The application runs on the harness's superuser pool, which
 *   bypasses RLS, so what these tests show about isolation is what the queries themselves do.
 * - The provider on connections of a non-superuser role, where Postgres applies the table's
 *   policies as it does for the deployed application.
 * - The table's CHECK constraints against the GraphQL enums.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy(
      {},
      {
        has: () => true,
        get: (_, key) =>
          key === 'then'
            ? undefined
            : () => {
                throw new Error(`${String(key)} is stubbed in the agent feedback test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The business most callers act for. */
const OWNER_ID = makeUUID('business', 'agent-feedback-owner');
/** The operator's other business. */
const SECOND_OWNER_ID = makeUUID('business', 'agent-feedback-second-owner');
/** A business none of the callers above belongs to. */
const OUTSIDE_OWNER_ID = makeUUID('business', 'agent-feedback-outside-owner');
const OWNER_IDS = [OWNER_ID, SECOND_OWNER_ID, OUTSIDE_OWNER_ID];

/** Business owner of OWNER. */
const USER_ID = makeUUID('user', 'agent-feedback-user');
/** Employee of OWNER. */
const COLLEAGUE_ID = makeUUID('user', 'agent-feedback-colleague');
/** Super admin; business owner of OWNER (primary) and of SECOND. */
const OPERATOR_ID = makeUUID('user', 'agent-feedback-operator');
/** Business owner of OUTSIDE. */
const OUTSIDE_USER_ID = makeUUID('user', 'agent-feedback-outside-user');
const USER_IDS = [USER_ID, COLLEAGUE_ID, OPERATOR_ID, OUTSIDE_USER_ID];

/** An API key of OWNER, as the caller sends it. Only its hash is stored. */
const API_KEY = 'agent-feedback-integration-test-key';
const API_KEY_HASH = createHash('sha256').update(API_KEY).digest('hex');

const FEEDBACK_FIELDS = 'id businessId kind summary details subject agentName status createdAt';
const SUBMIT = /* GraphQL */ `
  mutation Submit($input: AgentFeedbackInput!) {
    submitAgentFeedback(input: $input) { ${FEEDBACK_FIELDS} }
  }
`;
const LIST = /* GraphQL */ `
  query List($status: AgentFeedbackStatus, $limit: Int) {
    agentFeedback(status: $status, limit: $limit) { ${FEEDBACK_FIELDS} }
  }
`;
const LIST_WITH_DEFAULT_LIMIT = /* GraphQL */ `
  query ListWithDefaultLimit {
    agentFeedback {
      id
    }
  }
`;
const SET_STATUS = /* GraphQL */ `
  mutation SetStatus($id: UUID!, $status: AgentFeedbackStatus!) {
    setAgentFeedbackStatus(id: $id, status: $status) { ${FEEDBACK_FIELDS} }
  }
`;

type Feedback = {
  id: string;
  kind: string;
  summary: string;
  details: string | null;
  subject: string | null;
  agentName: string | null;
  status: string;
  createdAt: string;
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; path?: string[]; extensions?: { code?: string } }>;
};

type Caller = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
/** Connections of a non-superuser role, so the table's RLS policies apply. */
let rlsPool: Pool;

let asUser: Caller;
let asColleague: Caller;
let asOperator: Caller;
/** The operator with `X-Business-Scope` naming their second business alone. */
let asOperatorOnSecond: Caller;
let asOutsideUser: Caller;
let asApiKey: Caller;
let asNobody: Caller;

async function run<T>(
  caller: Caller,
  query: string,
  variables: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const response = await caller.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

/** Runs an operation that must succeed, and returns its data. */
async function ok<T>(
  caller: Caller,
  query: string,
  variables: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Promise<T> {
  const json = await run<T>(caller, query, variables, headers);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

/** Runs an operation that must fail, and returns its first error's message and code. */
async function fails(caller: Caller, query: string, variables: Record<string, unknown> = {}) {
  const json = await run(caller, query, variables);
  expect(json.errors?.length).toBeGreaterThan(0);
  const [error] = json.errors!;
  return { message: error.message, code: error.extensions?.code };
}

const input = (overrides: Record<string, unknown> = {}) => ({
  kind: 'MISSING_CAPABILITY',
  summary: 'Add a filter by tag to allCharges',
  ...overrides,
});

const submit = (
  caller: Caller,
  overrides: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) =>
  ok<{ submitAgentFeedback: Feedback }>(caller, SUBMIT, { input: input(overrides) }, headers).then(
    data => data.submitAgentFeedback,
  );

const list = (caller: Caller, variables: Record<string, unknown> = {}) =>
  ok<{ agentFeedback: Feedback[] }>(caller, LIST, variables).then(data => data.agentFeedback);

const setStatus = (caller: Caller, id: string, status: string) =>
  ok<{ setAgentFeedbackStatus: Feedback }>(caller, SET_STATUS, { id, status }).then(
    data => data.setAgentFeedbackStatus,
  );

type Row = {
  id: string;
  owner_id: string;
  user_id: string | null;
  kind: string;
  summary: string;
  details: string | null;
  subject: string | null;
  agent_name: string | null;
  client: string | null;
  status: string;
  created_at: Date;
  updated_at: Date;
};

/** A business's stored rows, oldest first, read as superuser. */
async function rowsOf(ownerId = OWNER_ID): Promise<Row[]> {
  const { rows } = await db
    .getPool()
    .query<Row>(
      `SELECT * FROM ${qualifyTable('agent_feedback')} WHERE owner_id = $1 ORDER BY created_at, id`,
      [ownerId],
    );
  return rows;
}

/**
 * Writes `count` rows straight into the table, as superuser: feedback the caller is taken to have
 * sent `age` ago. Returns their ids, oldest first.
 */
async function seed(
  count: number,
  {
    ownerId = OWNER_ID,
    userId = USER_ID as string | null,
    age = '0 seconds',
    status = 'NEW',
  }: { ownerId?: string; userId?: string | null; age?: string; status?: string } = {},
): Promise<string[]> {
  const { rows } = await db.getPool().query<{ id: string }>(
    `INSERT INTO ${qualifyTable('agent_feedback')}
       (owner_id, user_id, kind, summary, status, created_at)
     SELECT $1, $2, 'IDEA', 'seeded ' || n, $3,
            now() - $4::interval - (($5::int - n) * interval '1 millisecond')
     FROM generate_series(1, $5::int) AS n
     RETURNING id`,
    [ownerId, userId, status, age, count],
  );
  return rows.map(row => row.id);
}

const removeFeedback = () =>
  db
    .getPool()
    .query(`DELETE FROM ${qualifyTable('agent_feedback')} WHERE owner_id = ANY($1)`, [OWNER_IDS]);

/** Deletes everything the suite created. Safe to run when nothing exists. */
async function removeFixtures() {
  const pool = db.getPool();
  await removeFeedback();
  await pool.query(`DELETE FROM ${qualifyTable('super_admins')} WHERE user_id = $1`, [OPERATOR_ID]);
  await pool.query(`DELETE FROM ${qualifyTable('api_keys')} WHERE key_hash = $1`, [API_KEY_HASH]);
  await pool.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
    USER_IDS,
  ]);
  await pool.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
    OWNER_IDS,
  ]);
  await pool.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
    [OWNER_IDS],
  );
  await pool.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [OWNER_IDS]);
  await pool.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
    OWNER_IDS,
  ]);
}

async function ensureBusiness(id: string, name: string) {
  const pool = db.getPool();
  await pool.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL) ON CONFLICT (id) DO NOTHING`,
    [id, name],
  );
  await pool.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id)
     VALUES ($1, 'ISR', $1) ON CONFLICT (id) DO NOTHING`,
    [id],
  );
  await pool.query(`UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`, [
    id,
  ]);
  await pool.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
     ON CONFLICT DO NOTHING`,
    [id],
  );
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await removeFixtures();
  const pool = db.getPool();

  await ensureBusiness(OWNER_ID, 'Agent feedback owner');
  await ensureBusiness(SECOND_OWNER_ID, 'Agent feedback second owner');
  await ensureBusiness(OUTSIDE_OWNER_ID, 'Agent feedback outside owner');

  // A user's primary business is the membership updated last: OWNER for the operator.
  const memberships: Array<[string, string, string, string]> = [
    [USER_ID, OWNER_ID, 'business_owner', '0 seconds'],
    [COLLEAGUE_ID, OWNER_ID, 'employee', '0 seconds'],
    [OPERATOR_ID, OWNER_ID, 'business_owner', '0 seconds'],
    [OPERATOR_ID, SECOND_OWNER_ID, 'business_owner', '1 day'],
    [OUTSIDE_USER_ID, OUTSIDE_OWNER_ID, 'business_owner', '0 seconds'],
  ];
  for (const [userId, businessId, roleId, age] of memberships) {
    await ensureUserAccount(pool, userId);
    await pool.query(
      `INSERT INTO ${qualifyTable('business_users')}
         (user_id, business_id, role_id, updated_at)
       VALUES ($1, $2, $3, now() - $4::interval)`,
      [userId, businessId, roleId, age],
    );
  }
  await pool.query(
    `INSERT INTO ${qualifyTable('super_admins')} (user_id, note)
     VALUES ($1, 'agent feedback integration test')`,
    [OPERATOR_ID],
  );
  await pool.query(
    `INSERT INTO ${qualifyTable('api_keys')} (business_id, role_id, key_hash, name)
     VALUES ($1, 'scraper', $2, 'agent feedback integration test')`,
    [OWNER_ID, API_KEY_HASH],
  );

  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  const callerWith = (rawAuth: Record<string, unknown>): Caller =>
    createYoga({
      maskedErrors: false,
      logging: false,
      plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
      context: () => ({ env, pool, rawAuth }),
    });
  const devUser = (userId: string, scopeBusinessId?: string) =>
    callerWith({
      authType: 'devBypass',
      token: userId,
      ...(scopeBusinessId
        ? { requestedBusinessScope: { kind: 'valid', businessIds: [scopeBusinessId] } }
        : {}),
    });
  asUser = devUser(USER_ID);
  asColleague = devUser(COLLEAGUE_ID);
  asOperator = devUser(OPERATOR_ID);
  asOperatorOnSecond = devUser(OPERATOR_ID, SECOND_OWNER_ID);
  asOutsideUser = devUser(OUTSIDE_USER_ID);
  asApiKey = callerWith({ authType: 'apiKey', token: API_KEY });
  asNobody = callerWith({ authType: null, token: null });

  await ensureRlsRole(pool, {
    grants: [{ table: 'agent_feedback', privileges: 'SELECT, INSERT, UPDATE, DELETE' }],
  });
  // A superuser may SET ROLE to anyone, so every connection of this pool drops to the RLS role
  // before its first statement (pg runs a client's queries in order).
  rlsPool = new Pool({ ...testDbConfig, max: 4, types: pgTypeParsers });
  rlsPool.on('connect', client => {
    void client.query(`SET ROLE ${RLS_TEST_ROLE}`);
  });
});

beforeEach(removeFeedback);

afterAll(async () => {
  if (!db) {
    return;
  }
  await rlsPool?.end();
  await dropRlsRole(db.getPool());
  await removeFixtures();
  // The shared pool stays open: other suites running alongside use it too.
});

describe('submitAgentFeedback', () => {
  it('stores what the agent sent, for the caller, their business and the agent client', async () => {
    const feedback = await submit(
      asUser,
      {
        kind: 'CONFUSING',
        summary: '  Say which date allCharges filters by  ',
        details: ' I assumed the transaction date. ',
        subject: ' Query.allCharges ',
        agentName: ' claude ',
      },
      { 'X-Agent-Client': 'accounter-mcp/9.9.9' },
    );

    expect(feedback).toEqual({
      id: expect.any(String),
      businessId: OWNER_ID,
      kind: 'CONFUSING',
      summary: 'Say which date allCharges filters by',
      details: 'I assumed the transaction date.',
      subject: 'Query.allCharges',
      agentName: 'claude',
      status: 'NEW',
      createdAt: expect.any(String),
    });
    const [row, ...rest] = await rowsOf();
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      id: feedback.id,
      owner_id: OWNER_ID,
      user_id: USER_ID,
      kind: 'CONFUSING',
      summary: 'Say which date allCharges filters by',
      details: 'I assumed the transaction date.',
      subject: 'Query.allCharges',
      agent_name: 'claude',
      client: 'accounter-mcp/9.9.9',
      status: 'NEW',
    });
    expect(new Date(feedback.createdAt)).toEqual(row.created_at);
  });

  it('stores nulls for what was left out, and no client without the header', async () => {
    await submit(asUser);

    expect((await rowsOf())[0]).toMatchObject({
      details: null,
      subject: null,
      agent_name: null,
      client: null,
    });
  });

  it('takes feedback from any member, whatever their role', async () => {
    await submit(asColleague, { summary: 'from an employee' });

    expect((await rowsOf())[0]).toMatchObject({ user_id: COLLEAGUE_ID, owner_id: OWNER_ID });
  });

  it("records an API key's feedback for its business, with no user", async () => {
    const feedback = await submit(asApiKey, { kind: 'BUG', summary: 'from an API key' });

    expect((await rowsOf())[0]).toMatchObject({
      id: feedback.id,
      owner_id: OWNER_ID,
      user_id: null,
      kind: 'BUG',
    });
  });

  it('records it for the business the request writes to', async () => {
    await submit(asOperator, { summary: 'default scope' });
    await submit(asOperatorOnSecond, { summary: 'scoped to the second business' });

    expect((await rowsOf(OWNER_ID)).map(row => row.summary)).toEqual(['default scope']);
    expect((await rowsOf(SECOND_OWNER_ID)).map(row => row.summary)).toEqual([
      'scoped to the second business',
    ]);
  });

  it.each([
    ['a blank summary', { summary: '   ' }],
    ['a summary over 500 characters', { summary: 'a'.repeat(501) }],
    ['details over 8000 characters', { details: 'a'.repeat(8001) }],
    ['a subject over 200 characters', { subject: 'a'.repeat(201) }],
    ['an agent name over 100 characters', { agentName: 'a'.repeat(101) }],
  ])('refuses %s with BAD_USER_INPUT and stores nothing', async (_name, overrides) => {
    const error = await fails(asUser, SUBMIT, { input: input(overrides) });

    expect(error.code).toBe('BAD_USER_INPUT');
    expect(await rowsOf()).toEqual([]);
  });

  it('stores texts of exactly the longest allowed length', async () => {
    await submit(asUser, {
      summary: 's'.repeat(500),
      details: 'd'.repeat(8000),
      subject: 'j'.repeat(200),
      agentName: 'n'.repeat(100),
    });

    expect(await rowsOf()).toHaveLength(1);
  });

  it('refuses a request that is not signed in', async () => {
    const error = await fails(asNobody, SUBMIT, { input: input() });

    expect(error.code).toBe('UNAUTHENTICATED');
    expect(await rowsOf()).toEqual([]);
  });

  describe('the cap of 50 in 24 hours', () => {
    it('takes the 50th from a user, refuses the 51st and stores nothing for it', async () => {
      await seed(49);

      await submit(asUser, { summary: 'the 50th' });
      const error = await fails(asUser, SUBMIT, { input: input({ summary: 'the 51st' }) });

      expect(error.code).toBe('TOO_MANY_REQUESTS');
      expect(error.message).toContain('this user already sent 50 in the last 24 hours');
      const rows = await rowsOf();
      expect(rows).toHaveLength(50);
      expect(rows.map(row => row.summary)).not.toContain('the 51st');
    });

    it('counts each user on their own', async () => {
      await seed(50);

      expect((await fails(asUser, SUBMIT, { input: input() })).code).toBe('TOO_MANY_REQUESTS');
      await expect(submit(asColleague)).resolves.toMatchObject({ status: 'NEW' });
    });

    it('stops counting feedback once it is 24 hours old', async () => {
      await seed(50, { age: '24 hours 1 minute' });

      await expect(submit(asUser)).resolves.toMatchObject({ status: 'NEW' });
    });

    it('counts the API keys of a business together, apart from its users', async () => {
      await seed(50, { userId: null });

      const error = await fails(asApiKey, SUBMIT, { input: input() });
      expect(error.code).toBe('TOO_MANY_REQUESTS');
      expect(error.message).toContain('this business already sent 50 in the last 24 hours');
      // The business's users are not held back by its API keys' feedback, nor the reverse.
      await expect(submit(asUser)).resolves.toMatchObject({ status: 'NEW' });
      await removeFeedback();
      await seed(50);
      await expect(submit(asApiKey)).resolves.toMatchObject({ status: 'NEW' });
    });

    it('holds inside one operation too: aliases past the cap are refused', async () => {
      await seed(48);

      const json = await run(
        asUser,
        /* GraphQL */ `
          mutation Three($input: AgentFeedbackInput!) {
            first: submitAgentFeedback(input: $input) {
              id
            }
            second: submitAgentFeedback(input: $input) {
              id
            }
            third: submitAgentFeedback(input: $input) {
              id
            }
          }
        `,
        { input: input() },
      );

      expect(json.errors).toHaveLength(1);
      expect(json.errors![0]).toMatchObject({
        path: ['third'],
        extensions: { code: 'TOO_MANY_REQUESTS' },
      });
      expect(await rowsOf()).toHaveLength(50);
    });
  });
});

describe('agentFeedback', () => {
  it("lists a business's feedback newest first, whoever sent it", async () => {
    const first = await submit(asUser, { summary: 'first, from the owner' });
    const second = await submit(asApiKey, { summary: 'second, from an API key' });
    const third = await submit(asColleague, { summary: 'third, from a colleague' });

    for (const caller of [asUser, asApiKey]) {
      expect(await list(caller)).toEqual([third, second, first]);
    }
  });

  it('is not shown to an employee, who may send feedback and not read it', async () => {
    await submit(asUser, { summary: 'about a charge of the business' });

    expect((await fails(asColleague, LIST)).code).toBe('FORBIDDEN');
  });

  it('shows a business nothing of another business', async () => {
    const mine = await submit(asUser);
    const theirs = await submit(asOutsideUser, { summary: 'from the outside business' });

    expect(await list(asUser)).toEqual([mine]);
    expect(await list(asOutsideUser)).toEqual([theirs]);
  });

  it('gives a super admin their own businesses, and no others', async () => {
    const [ownerRow] = await seed(1, { ownerId: OWNER_ID });
    const [secondRow] = await seed(1, { ownerId: SECOND_OWNER_ID, userId: null });
    await seed(1, { ownerId: OUTSIDE_OWNER_ID, userId: OUTSIDE_USER_ID });

    expect((await list(asOperator)).map(feedback => feedback.id).sort()).toEqual(
      [ownerRow, secondRow].sort(),
    );
    // Narrowing the request's scope narrows the list with it.
    expect((await list(asOperatorOnSecond)).map(feedback => feedback.id)).toEqual([secondRow]);
  });

  it('filters by status', async () => {
    const [newRow] = await seed(1);
    const [doneRow] = await seed(1, { status: 'DONE' });

    expect((await list(asUser, { status: 'DONE' })).map(feedback => feedback.id)).toEqual([
      doneRow,
    ]);
    expect((await list(asUser, { status: 'NEW' })).map(feedback => feedback.id)).toEqual([newRow]);
    expect(await list(asUser, { status: 'DISMISSED' })).toEqual([]);
  });

  it('returns 50 by default, the newest ones', async () => {
    const ids = await seed(60);

    const data = await ok<{ agentFeedback: Array<{ id: string }> }>(
      asUser,
      LIST_WITH_DEFAULT_LIMIT,
    );

    expect(data.agentFeedback.map(feedback => feedback.id)).toEqual(ids.reverse().slice(0, 50));
  });

  it('keeps limit between 1 and 200', async () => {
    const ids = await seed(205);
    const newestFirst = ids.reverse();

    expect((await list(asUser, { limit: 3 })).map(feedback => feedback.id)).toEqual(
      newestFirst.slice(0, 3),
    );
    expect(await list(asUser, { limit: 0 })).toHaveLength(1);
    expect(await list(asUser, { limit: -10 })).toHaveLength(1);
    expect(await list(asUser, { limit: null })).toHaveLength(50);
    expect(await list(asUser, { limit: 200 })).toHaveLength(200);
    expect(await list(asUser, { limit: 100_000 })).toHaveLength(200);
  });

  it('refuses a request that is not signed in', async () => {
    expect((await fails(asNobody, LIST)).code).toBe('UNAUTHENTICATED');
  });
});

describe('setAgentFeedbackStatus', () => {
  it('refuses everyone who is not a super admin, and changes nothing', async () => {
    const [id] = await seed(1);

    expect((await fails(asColleague, SET_STATUS, { id, status: 'DONE' })).code).toBe('FORBIDDEN');
    for (const caller of [asUser, asApiKey]) {
      const error = await fails(caller, SET_STATUS, { id, status: 'DONE' });
      expect(error.code).toBe('FORBIDDEN');
      expect(error.message).toBe(
        'Only platform operators (super admins) can set the status of agent feedback',
      );
    }
    expect((await fails(asNobody, SET_STATUS, { id, status: 'DONE' })).code).toBe(
      'UNAUTHENTICATED',
    );
    expect((await rowsOf())[0].status).toBe('NEW');
  });

  it('lets a super admin triage feedback of the business they write to', async () => {
    const feedback = await submit(asUser, { kind: 'BUG', summary: 'to be triaged' });

    const updated = await setStatus(asOperator, feedback.id, 'ACKNOWLEDGED');

    expect(updated).toEqual({ ...feedback, status: 'ACKNOWLEDGED' });
    expect(await list(asUser, { status: 'ACKNOWLEDGED' })).toEqual([updated]);
    const [row] = await rowsOf();
    expect(row.status).toBe('ACKNOWLEDGED');
    expect(row.updated_at.getTime()).toBeGreaterThan(row.created_at.getTime());
  });

  it('answers NOT_FOUND for an id that does not exist', async () => {
    const error = await fails(asOperator, SET_STATUS, {
      id: makeUUID('agent-feedback', 'no such feedback'),
      status: 'DONE',
    });

    expect(error.code).toBe('NOT_FOUND');
  });

  it('answers NOT_FOUND for feedback of a business the super admin is not in', async () => {
    const [id] = await seed(1, { ownerId: OUTSIDE_OWNER_ID, userId: OUTSIDE_USER_ID });

    const error = await fails(asOperator, SET_STATUS, { id, status: 'DISMISSED' });

    expect(error).toEqual({ code: 'NOT_FOUND', message: `Agent feedback "${id}" not found` });
    expect((await rowsOf(OUTSIDE_OWNER_ID))[0].status).toBe('NEW');
  });

  it("reaches feedback of the super admin's other business through X-Business-Scope", async () => {
    const [id] = await seed(1, { ownerId: SECOND_OWNER_ID, userId: null });

    // Readable in the default scope, but the request writes to the primary business.
    const error = await fails(asOperator, SET_STATUS, { id, status: 'DONE' });
    expect(error.code).toBe('FORBIDDEN');
    expect(error.message).toBe(
      `Agent feedback "${id}" belongs to business "${SECOND_OWNER_ID}", which is not the ` +
        'business this request writes to. Send the X-Business-Scope header with only that ' +
        'business id to change it',
    );
    expect((await rowsOf(SECOND_OWNER_ID))[0].status).toBe('NEW');

    await expect(setStatus(asOperatorOnSecond, id, 'DONE')).resolves.toMatchObject({
      id,
      status: 'DONE',
    });
    expect((await rowsOf(SECOND_OWNER_ID))[0].status).toBe('DONE');
  });

  it('moves through every status the schema declares', async () => {
    const [id] = await seed(1);

    for (const status of enumValues('AgentFeedbackStatus')) {
      await expect(setStatus(asOperator, id, status)).resolves.toMatchObject({ status });
    }
  });
});

/** The values of one of the module's GraphQL enums, read from its typeDefs. */
function enumValues(name: string): string[] {
  const definition = agentTypeDefs.definitions.find(
    (node): node is EnumTypeDefinitionNode =>
      node.kind === Kind.ENUM_TYPE_DEFINITION && node.name.value === name,
  );
  return (definition?.values ?? []).map(value => value.name.value);
}

describe('the table against the GraphQL enums', () => {
  const insert = (column: 'kind' | 'status', value: string) =>
    db.getPool().query(
      `INSERT INTO ${qualifyTable('agent_feedback')} (owner_id, kind, summary, status)
       VALUES ($1, $2, 'enum check', $3)`,
      column === 'kind' ? [OWNER_ID, value, 'NEW'] : [OWNER_ID, 'IDEA', value],
    );

  it('accepts every AgentFeedbackKind through the API', async () => {
    const kinds = enumValues('AgentFeedbackKind');
    expect(kinds).toHaveLength(6);

    for (const kind of kinds) {
      await expect(submit(asUser, { kind })).resolves.toMatchObject({ kind });
    }
  });

  it('accepts every AgentFeedbackStatus in the column', async () => {
    const statuses = enumValues('AgentFeedbackStatus');
    expect(statuses).toHaveLength(4);

    for (const status of statuses) {
      await expect(insert('status', status)).resolves.toMatchObject({ rowCount: 1 });
    }
  });

  it('rejects a kind or a status that is not in the enums', async () => {
    await expect(insert('kind', 'RANT')).rejects.toMatchObject({
      code: '23514',
      constraint: 'agent_feedback_kind_check',
    });
    await expect(insert('status', 'WONTFIX')).rejects.toMatchObject({
      code: '23514',
      constraint: 'agent_feedback_status_check',
    });
  });

  it('holds a row written by any path to the length limits', async () => {
    const withSummary = (summary: string) =>
      db.getPool().query(
        `INSERT INTO ${qualifyTable('agent_feedback')} (owner_id, kind, summary)
         VALUES ($1, 'IDEA', $2)`,
        [OWNER_ID, summary],
      );

    await expect(withSummary('')).rejects.toMatchObject({
      constraint: 'agent_feedback_summary_length',
    });
    await expect(withSummary('a'.repeat(501))).rejects.toMatchObject({
      constraint: 'agent_feedback_summary_length',
    });
    // 500 characters as Postgres counts them, which is how the server counts them too.
    await expect(withSummary('🙂'.repeat(500))).resolves.toMatchObject({ rowCount: 1 });
  });
});

describe('row-level security (non-superuser connections)', () => {
  const dbClients: TenantAwareDBClient[] = [];

  /**
   * The provider as one request would get it: reading `businessIds`, writing to the first of
   * them, on a connection where the table's policies apply.
   */
  function sessionOf(businessIds: string[], userId = USER_ID): AgentFeedbackProvider {
    const authContext: AuthContext = {
      authType: 'session',
      user: {
        userId,
        email: '',
        roleId: 'business_owner',
        permissions: [],
        emailVerified: true,
        permissionsVersion: 0,
      },
      tenant: { businessId: businessIds[0] },
      memberships: businessIds.map(businessId => ({ businessId, roleId: 'business_owner' })),
      activeReadScope: { businessIds },
    };
    const client = new TenantAwareDBClient(new DBProvider(rlsPool), {
      getAuthContext: () => Promise.resolve(authContext),
    } as unknown as AuthContextProvider);
    dbClients.push(client);
    return new AgentFeedbackProvider(client);
  }

  const feedbackOf = (ownerId: string, userId: string | null = USER_ID) => ({
    ownerId,
    userId,
    kind: 'IDEA',
    summary: 'under RLS',
    details: null,
    subject: null,
    agentName: null,
    client: null,
    maxInLast24Hours: 50,
  });

  afterEach(async () => {
    // Each provider is one simulated request: release its connection as the request plugin does.
    await Promise.all(dbClients.splice(0).map(client => client.dispose()));
  });

  it('lets a business write, read and update its own feedback under the policies', async () => {
    const row = await sessionOf([OWNER_ID]).insertAgentFeedback(feedbackOf(OWNER_ID));

    expect(row).toMatchObject({ owner_id: OWNER_ID, user_id: USER_ID, status: 'NEW' });
    await expect(
      sessionOf([OWNER_ID]).getAgentFeedback({ ownerIds: [OWNER_ID], status: null, limit: 10 }),
    ).resolves.toEqual([row]);
    await expect(
      sessionOf([OWNER_ID]).updateAgentFeedbackStatus({
        id: row!.id,
        ownerId: OWNER_ID,
        status: 'DONE',
      }),
    ).resolves.toMatchObject({ id: row!.id, status: 'DONE' });
  });

  it("another business cannot read a business's feedback, even naming its owner", async () => {
    const [id] = await seed(1);
    const outside = () => sessionOf([OUTSIDE_OWNER_ID], OUTSIDE_USER_ID);

    await expect(
      outside().getAgentFeedback({
        ownerIds: [OWNER_ID, OUTSIDE_OWNER_ID],
        status: null,
        limit: 10,
      }),
    ).resolves.toEqual([]);
    await expect(
      outside().getAgentFeedbackById({ id, ownerIds: [OWNER_ID] }),
    ).resolves.toBeUndefined();
  });

  it('another business cannot write feedback in its name', async () => {
    await expect(
      sessionOf([OUTSIDE_OWNER_ID], OUTSIDE_USER_ID).insertAgentFeedback(feedbackOf(OWNER_ID)),
    ).rejects.toMatchObject({ code: '42501' });

    expect(await rowsOf()).toEqual([]);
  });

  it('another business cannot change its feedback, even naming its owner', async () => {
    const [id] = await seed(1);

    await expect(
      sessionOf([OUTSIDE_OWNER_ID], OUTSIDE_USER_ID).updateAgentFeedbackStatus({
        id,
        ownerId: OWNER_ID,
        status: 'DISMISSED',
      }),
    ).resolves.toBeUndefined();
    expect((await rowsOf())[0].status).toBe('NEW');
  });

  it('a request reading two businesses changes only the one it writes to', async () => {
    const [ownerRow] = await seed(1, { ownerId: OWNER_ID });
    const [secondRow] = await seed(1, { ownerId: SECOND_OWNER_ID });
    // Reads OWNER and SECOND, writes to OWNER.
    const both = () => sessionOf([OWNER_ID, SECOND_OWNER_ID], OPERATOR_ID);

    const readable = await both().getAgentFeedback({
      ownerIds: [OWNER_ID, SECOND_OWNER_ID],
      status: null,
      limit: 10,
    });
    expect(readable.map(row => row.id).sort()).toEqual([ownerRow, secondRow].sort());

    await expect(
      both().updateAgentFeedbackStatus({ id: secondRow, ownerId: SECOND_OWNER_ID, status: 'DONE' }),
    ).resolves.toBeUndefined();
    await expect(
      both().insertAgentFeedback(feedbackOf(SECOND_OWNER_ID, OPERATOR_ID)),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      both().updateAgentFeedbackStatus({ id: ownerRow, ownerId: OWNER_ID, status: 'DONE' }),
    ).resolves.toMatchObject({ status: 'DONE' });
    expect((await rowsOf(SECOND_OWNER_ID)).map(row => row.status)).toEqual(['NEW']);
  });

  it("counts a user's feedback across the businesses the request reads", async () => {
    // The operator sent 50 for their second business.
    await seed(50, { ownerId: SECOND_OWNER_ID, userId: OPERATOR_ID });

    // Reading both businesses, those 50 count, though this one would go to OWNER.
    await expect(
      sessionOf([OWNER_ID, SECOND_OWNER_ID], OPERATOR_ID).insertAgentFeedback(
        feedbackOf(OWNER_ID, OPERATOR_ID),
      ),
    ).resolves.toBeUndefined();
    // Reading OWNER alone, the request cannot see them and they do not count.
    await expect(
      sessionOf([OWNER_ID], OPERATOR_ID).insertAgentFeedback(feedbackOf(OWNER_ID, OPERATOR_ID)),
    ).resolves.toMatchObject({ owner_id: OWNER_ID });
  });
});
