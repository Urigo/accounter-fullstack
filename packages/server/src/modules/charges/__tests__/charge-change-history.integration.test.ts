import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import { Pool } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { dropRlsRole, ensureRlsRole, RLS_TEST_ROLE } from '../../../__tests__/helpers/rls-role.js';
import { qualifyTable, testDbConfig } from '../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../environment.js';
import { createGraphQLApp } from '../../../modules-app.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';
import { pgTypeParsers } from '../../../shared/helpers/pg-type-parsers.js';

/**
 * The change history of a charge's own fields, end to end against a real database: the triggers
 * the `charge-field-changes` migration puts on `charges`, the session settings
 * `TenantAwareDBClient` gives them, and `Charge.changeHistory` / `chargeChangeHistory`.
 *
 * The application runs on the harness's superuser pool, which bypasses RLS; the RLS policies of the
 * history table are checked on a non-superuser role at the end.
 */

// See timeless-dates.integration.test.ts: keep graphql in one (CommonJS) realm with graphql-modules
vi.mock('graphql', () => createRequire(import.meta.url)('graphql'));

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
                throw new Error(`${String(key)} is stubbed in the charge change history test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'charge-history-owner');
const OUTSIDE_OWNER_ID = makeUUID('business', 'charge-history-outside-owner');
const OWNER_IDS = [OWNER_ID, OUTSIDE_OWNER_ID];
const USER_ID = makeUUID('user', 'charge-history-user');
const CHARGE_ID = makeUUID('charge', 'charge-history-charge');

const CHANGE_FIELDS =
  'chargeId field oldValue newValue changedAt userId source agentClient requestId';
const UPDATE = /* GraphQL */ `
  mutation Update($chargeId: UUID!, $fields: UpdateChargeInput!) {
    updateCharge(chargeId: $chargeId, fields: $fields) {
      ... on UpdateChargeSuccessfulResult {
        charge {
          id
          changeHistory { ${CHANGE_FIELDS} }
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;
const HISTORY = /* GraphQL */ `
  query History($chargeId: UUID!) {
    chargeChangeHistory(chargeId: $chargeId) { ${CHANGE_FIELDS} }
  }
`;

type Change = {
  chargeId: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  changedAt: string;
  userId: string | null;
  source: string;
  agentClient: string | null;
  requestId: string | null;
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string }>;
};

type Caller = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
let asUser: Caller;

async function ok<T>(
  query: string,
  variables: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<T> {
  const response = await asUser.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json()) as GraphQLResponse<T>;
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const update = (fields: Record<string, unknown>, headers: Record<string, string> = {}) =>
  ok<{ updateCharge: { charge: { id: string; changeHistory: Change[] } } }>(
    UPDATE,
    { chargeId: CHARGE_ID, fields },
    headers,
  ).then(data => data.updateCharge.charge.changeHistory);

const history = (chargeId = CHARGE_ID) =>
  ok<{ chargeChangeHistory: Change[] }>(HISTORY, { chargeId }).then(
    data => data.chargeChangeHistory,
  );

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

async function resetCharge() {
  const pool = db.getPool();
  await pool.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = ANY($1)`, [OWNER_IDS]);
  await pool.query(
    `DELETE FROM ${qualifyTable('charge_field_changes')} WHERE owner_id = ANY($1)`,
    [OWNER_IDS],
  );
  await pool.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type) VALUES ($1, $2, 'COMMON')`,
    [CHARGE_ID, OWNER_ID],
  );
  // The fixture's own insert and the cleanup above are not changes worth checking.
  await pool.query(
    `DELETE FROM ${qualifyTable('charge_field_changes')} WHERE owner_id = ANY($1)`,
    [OWNER_IDS],
  );
}

async function removeFixtures() {
  const pool = db.getPool();
  await pool.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = ANY($1)`, [OWNER_IDS]);
  await pool.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER_ID]);
  await pool.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
    OWNER_IDS,
  ]);
  await pool.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
    [OWNER_IDS],
  );
  // Cascades to the history rows.
  await pool.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [OWNER_IDS]);
  await pool.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
    OWNER_IDS,
  ]);
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await removeFixtures();
  const pool = db.getPool();

  await ensureBusiness(OWNER_ID, 'Charge history owner');
  await ensureBusiness(OUTSIDE_OWNER_ID, 'Charge history outside owner');
  await pool.query(
    `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
     VALUES ($1, $2, 'business_owner')`,
    [USER_ID, OWNER_ID],
  );

  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  asUser = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(resetCharge);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeFixtures();
  // The shared pool stays open: other suites running alongside use it too.
});

describe('the change history of a charge', () => {
  it('records each changed field, with the user, the agent client and the request', async () => {
    const changes = await update(
      { type: 'INTERNAL', optionalVAT: true },
      { 'X-Agent-Client': 'accounter-mcp/1.0.0', 'X-Request-Id': 'charge-history-req-1' },
    );

    const common = {
      chargeId: CHARGE_ID,
      changedAt: expect.any(String),
      userId: USER_ID,
      source: 'AGENT',
      agentClient: 'accounter-mcp/1.0.0',
      requestId: expect.any(String),
    };
    expect(changes).toHaveLength(2);
    expect(changes).toEqual(
      expect.arrayContaining([
        { ...common, field: 'TYPE', oldValue: 'COMMON', newValue: 'INTERNAL' },
        { ...common, field: 'OPTIONAL_VAT', oldValue: 'false', newValue: 'true' },
      ]),
    );
    // Both changes were made by one request, and say which.
    expect(new Set(changes.map(change => change.requestId)).size).toBe(1);
  });

  it('records a change from the web app as the user, and nothing for a value set again', async () => {
    await update({ type: 'INTERNAL' });
    const changes = await update({ type: 'INTERNAL', userDescription: 'Office rent' });

    expect(changes.map(({ field, oldValue, newValue, source, agentClient, userId }) => ({
      field,
      oldValue,
      newValue,
      source,
      agentClient,
      userId,
    }))).toEqual([
      // newest first
      {
        field: 'USER_DESCRIPTION',
        oldValue: null,
        newValue: 'Office rent',
        source: 'USER',
        agentClient: null,
        userId: USER_ID,
      },
      {
        field: 'TYPE',
        oldValue: 'COMMON',
        newValue: 'INTERNAL',
        source: 'USER',
        agentClient: null,
        userId: USER_ID,
      },
    ]);
  });

  it('records a change made straight in the database, with no user', async () => {
    await db
      .getPool()
      .query(`UPDATE ${qualifyTable('charges')} SET accountant_status = 'APPROVED' WHERE id = $1`, [
        CHARGE_ID,
      ]);

    expect(await history()).toEqual([
      {
        chargeId: CHARGE_ID,
        field: 'ACCOUNTANT_STATUS',
        oldValue: 'UNAPPROVED',
        newValue: 'APPROVED',
        changedAt: expect.any(String),
        userId: null,
        source: 'DATABASE',
        agentClient: null,
        requestId: null,
      },
    ]);
  });

  it('keeps the history of a deleted charge, with the deletion', async () => {
    await update({ type: 'INTERNAL' });
    // As a merge deletes the merged charges. Through the API that needs the business's admin
    // context, which this suite does not seed; the trigger is the same either way.
    await db.getPool().query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [CHARGE_ID]);

    const changes = await history();
    expect(changes.map(({ field, oldValue, newValue, source }) => ({
      field,
      oldValue,
      newValue,
      source,
    }))).toEqual([
      { field: 'DELETED', oldValue: 'INTERNAL', newValue: null, source: 'DATABASE' },
      { field: 'TYPE', oldValue: 'COMMON', newValue: 'INTERNAL', source: 'USER' },
    ]);
  });
});

describe('row-level security of the history', () => {
  let rlsPool: Pool;

  beforeAll(async () => {
    await ensureRlsRole(db.getPool(), {
      grants: [
        { table: 'charges', privileges: 'SELECT, UPDATE' },
        { table: 'charge_field_changes', privileges: 'SELECT, INSERT' },
      ],
    });
    rlsPool = new Pool({ ...testDbConfig, max: 2, types: pgTypeParsers });
    rlsPool.on('connect', client => {
      void client.query(`SET ROLE ${RLS_TEST_ROLE}`);
    });
  });

  afterAll(async () => {
    await rlsPool?.end();
    await dropRlsRole(db.getPool());
  });

  /** Runs `statements` in one transaction as the RLS role, acting for `businessId`. */
  async function asBusiness<T>(businessId: string, statement: string, params: unknown[] = []) {
    const client = await rlsPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.current_business_id', $1, true),
                set_config('app.current_business_scope', '', true),
                set_config('app.current_user_id', $2, true),
                set_config('app.auth_type', 'jwt', true),
                set_config('app.agent_client', '', true),
                set_config('app.request_id', 'rls-req', true)`,
        [businessId, USER_ID],
      );
      const result = await client.query<T & Record<string, unknown>>(statement, params);
      await client.query('COMMIT');
      return result.rows;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  it('records a change made under RLS, readable by its business only', async () => {
    await asBusiness(OWNER_ID, `UPDATE ${qualifyTable('charges')} SET type = 'INTERNAL' WHERE id = $1`, [
      CHARGE_ID,
    ]);

    const select = `SELECT field, new_value, user_id, request_id, db_user
                    FROM ${qualifyTable('charge_field_changes')} WHERE charge_id = $1`;
    expect(await asBusiness(OWNER_ID, select, [CHARGE_ID])).toEqual([
      {
        field: 'TYPE',
        new_value: 'INTERNAL',
        user_id: USER_ID,
        request_id: 'rls-req',
        db_user: RLS_TEST_ROLE,
      },
    ]);
    expect(await asBusiness(OUTSIDE_OWNER_ID, select, [CHARGE_ID])).toEqual([]);
  });
});
