import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyAdminContext } from '../../../__tests__/helpers/admin-context-builder.js';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { ensureUserAccount } from '../../../__tests__/helpers/seed-helpers.js';
import { qualifyTable } from '../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../environment.js';
import { createGraphQLApp } from '../../../modules-app.js';
import { dbCleanupPlugin } from '../../../plugins/db-cleanup-plugin.js';

/**
 * Saved report views, end to end through the real application and a real database: what a user
 * saves is theirs alone, in the business they saved it in.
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
                throw new Error(`${String(key)} is stubbed in the saved report views test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The business `db.seedAdmin()` creates; its admin context is the template for the suite's own */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const BUSINESS_A = makeUUID('business', 'saved-report-views-a');
const BUSINESS_B = makeUUID('business', 'saved-report-views-b');
const BUSINESSES = [BUSINESS_A, BUSINESS_B];
/** Owner of A */
const OWNER = makeUUID('user', 'saved-report-views-owner');
/** Accountant of A */
const ACCOUNTANT = makeUUID('user', 'saved-report-views-accountant');
/** Employee of A, who may not open the report */
const EMPLOYEE = makeUUID('user', 'saved-report-views-employee');
/** Owner of B */
const OWNER_OF_B = makeUUID('user', 'saved-report-views-owner-of-b');
const USERS = [OWNER, ACCOUNTANT, EMPLOYEE, OWNER_OF_B];

type View = { id: string; name: string; settings: string };
type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute<T>(
  query: string,
  variables: Record<string, unknown>,
  user: string,
): Promise<GraphQLResponse<T>> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': user },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const save = (name: string, settings: string, user = OWNER) =>
  execute<{ saveReportView: View }>(
    /* GraphQL */ `
      mutation SaveView($name: String!, $settings: String!) {
        saveReportView(input: { report: BALANCE, name: $name, settings: $settings }) {
          id
          name
          settings
        }
      }
    `,
    { name, settings },
    user,
  );

const remove = (id: string, user = OWNER) =>
  execute<{ deleteReportView: boolean }>(
    /* GraphQL */ `
      mutation DeleteView($id: UUID!) {
        deleteReportView(id: $id)
      }
    `,
    { id },
    user,
  );

async function listed(user = OWNER): Promise<Array<[name: string, settings: string]>> {
  const { data, errors } = await execute<{ savedReportViews: View[] }>(
    /* GraphQL */ `
      query Views {
        savedReportViews(report: BALANCE) {
          name
          settings
        }
      }
    `,
    {},
    user,
  );
  expect(errors).toBeUndefined();
  return data!.savedReportViews.map(({ name, settings }) => [name, settings]);
}

const removeViews = () =>
  withSuperuserClient(client =>
    client.query(`DELETE FROM ${qualifyTable('saved_report_views')} WHERE owner_id = ANY($1)`, [
      BUSINESSES,
    ]),
  );

/** Deletes everything the suite's businesses hold; safe to run when nothing exists */
async function removeBusinesses() {
  await removeViews();
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      USERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      BUSINESSES,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [BUSINESSES],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      BUSINESSES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      BUSINESSES,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeBusinesses();
  await withSuperuserClient(async client => {
    for (const id of BUSINESSES) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, 'Saved report views business', 'business', NULL)`,
        [id],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
        [id],
      );
      await client.query(
        `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
        [id],
      );
      await copyAdminContext(client, SEEDED_ADMIN_ID, id);
    }
    for (const userId of USERS) {
      await ensureUserAccount(client, userId);
    }
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $5, 'business_owner'), ($2, $5, 'accountant'), ($3, $5, 'employee'),
              ($4, $6, 'business_owner')`,
      [...USERS, ...BUSINESSES],
    );
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: ({ request }) => ({
      env,
      pool,
      rawAuth: { authType: 'devBypass', token: request.headers.get('x-test-user') },
    }),
  });
});

beforeEach(removeViews);

afterAll(async () => {
  if (db) {
    await removeBusinesses();
  }
});

describe('saved report views', () => {
  it('lists what was saved, by name whatever its case', async () => {
    await save('without the loan', 'notAccounts=1');
    await save('  All of it  ', '');
    await save('Quarters', 'period=quarterly');
    expect(await listed()).toEqual([
      ['All of it', ''],
      ['Quarters', 'period=quarterly'],
      ['without the loan', 'notAccounts=1'],
    ]);
  });

  it('replaces the view of the same name, in any letter case', async () => {
    const first = await save('Quarters', 'period=quarterly');
    const second = await save('QUARTERS', 'period=quarterly&compare=year-before');
    expect(second.data!.saveReportView.id).toBe(first.data!.saveReportView.id);
    expect(await listed()).toEqual([['QUARTERS', 'period=quarterly&compare=year-before']]);
  });

  it("keeps each user's views to themselves, in one business as in two", async () => {
    const { data } = await save('Mine', 'a=1');
    await save('Mine', 'a=2', ACCOUNTANT);
    await save('Mine', 'a=3', OWNER_OF_B);
    expect(await listed(OWNER)).toEqual([['Mine', 'a=1']]);
    expect(await listed(ACCOUNTANT)).toEqual([['Mine', 'a=2']]);
    expect(await listed(OWNER_OF_B)).toEqual([['Mine', 'a=3']]);

    for (const other of [ACCOUNTANT, OWNER_OF_B]) {
      const { errors } = await remove(data!.saveReportView.id, other);
      expect(errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
    }
    expect(await listed(OWNER)).toEqual([['Mine', 'a=1']]);
  });

  it('deletes a view once', async () => {
    const { data } = await save('Mine', '');
    expect((await remove(data!.saveReportView.id)).data).toEqual({ deleteReportView: true });
    expect(await listed()).toEqual([]);
    const again = await remove(data!.saveReportView.id);
    expect(again.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
  });

  it('refuses a name that is empty or too long, and counts an emoji as one character', async () => {
    for (const name of ['   ', 'x'.repeat(61)]) {
      const { errors } = await save(name, '');
      expect(errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    }
    expect((await save('📈'.repeat(60), '')).errors).toBeUndefined();
  });

  it('is closed to a role that may not open the report', async () => {
    expect((await save('Mine', '', EMPLOYEE)).errors).toBeDefined();
  });
});
