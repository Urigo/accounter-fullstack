import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { agentPlugins } from '../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { TestDatabase } from './helpers/db-setup.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Reading several businesses at once: a request works in one of them, and generating a ledger needs
 * the settings of the charge's own. End to end through the real application.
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
                throw new Error(`${String(key)} is stubbed in the ledger scope test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const id = (kind: string, name = kind) => makeUUID(kind, `ledger-scope-${name}`);

const OWNER_ID = makeUUID('business', 'Admin Business');
const OTHER_OWNER_ID = id('business', 'other-owner');
const USER = id('user');
const OTHER_CHARGE = id('charge', 'other');

type Response = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data?: any;
  errors?: Array<{ message: string }>;
};

let db: TestDatabase;
let yoga: {
  fetch: (url: string, init: RequestInit) => globalThis.Response | Promise<globalThis.Response>;
};

async function execute(query: string, variables = {}, scope?: string[]): Promise<Response> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(scope ? { 'x-business-scope': scope.join(',') } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as Response;
}

async function sql<T extends object>(text: string, params: unknown[] = []): Promise<T[]> {
  const client: PoolClient = await db.getPool().connect();
  try {
    return (await client.query<T>(text, params)).rows;
  } finally {
    client.release();
  }
}

const insert = (table: string, row: Record<string, unknown>) =>
  sql(
    `INSERT INTO ${qualifyTable(table)} (${Object.keys(row).join(', ')})
     VALUES (${Object.keys(row)
       .map((_, index) => `$${index + 1}`)
       .join(', ')})`,
    Object.values(row),
  );

async function removeAll() {
  await sql(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [OTHER_CHARGE]);
  await sql(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [OTHER_CHARGE]);
  await sql(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER]);
  await sql(`UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`, [
    OTHER_OWNER_ID,
  ]);
  await sql(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OTHER_OWNER_ID]);
  for (const table of ['businesses', 'financial_entities']) {
    await sql(`DELETE FROM ${qualifyTable(table)} WHERE id = $1`, [OTHER_OWNER_ID]);
  }
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeAll();

  await insert('financial_entities', {
    id: OTHER_OWNER_ID,
    name: 'Ledger scope other owner',
    type: 'business',
  });
  await insert('businesses', { id: OTHER_OWNER_ID, country: 'ISR', owner_id: OTHER_OWNER_ID });
  await insert('businesses_admin', { id: OTHER_OWNER_ID, owner_id: OTHER_OWNER_ID });
  // The most recently updated membership is the primary one: the business a request works in
  await insert('business_users', {
    user_id: USER,
    business_id: OTHER_OWNER_ID,
    role_id: 'business_owner',
    updated_at: '2020-01-01',
  });
  await insert('business_users', {
    user_id: USER,
    business_id: OWNER_ID,
    role_id: 'business_owner',
    updated_at: '2030-01-01',
  });
  await insert('charges', {
    id: OTHER_CHARGE,
    owner_id: OTHER_OWNER_ID,
    user_description: 'Other',
    type: 'COMMON',
  });
  await insert('ledger_records', {
    charge_id: OTHER_CHARGE,
    owner_id: OTHER_OWNER_ID,
    currency: 'ILS',
    invoice_date: '2026-03-01',
    value_date: '2026-03-01',
    debit_entity1: OTHER_OWNER_ID,
    debit_local_amount1: 100,
    credit_entity1: OTHER_OWNER_ID,
    credit_local_amount1: 100,
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      ...agentPlugins(transformedSchema, { confirmationSecret: 'ledger-scope-test-secret' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER } }),
  });
});

beforeEach(async () => {
  vi.restoreAllMocks();
  // some failures below are expected; their logs are noise here
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(async () => {
  if (!db) return;
  vi.restoreAllMocks();
  await removeAll();
});

describe('the ledger of a charge of another business in scope', () => {
  const LEDGER = /* GraphQL */ `
    query ($ids: [UUID!]!) {
      chargesByIDs(chargeIDs: $ids) {
        id
        metadata {
          ledgerCount
          invalidLedger
        }
        ledger {
          records {
            id
          }
          validate {
            isValid
            errors
          }
        }
      }
    }
  `;

  it('shows its stored records, and does not call the ledger invalid', async () => {
    const { data, errors } = await execute(LEDGER, { ids: [OTHER_CHARGE] }, [
      OWNER_ID,
      OTHER_OWNER_ID,
    ]);
    expect(errors).toBeUndefined();
    const [charge] = data.chargesByIDs;
    expect(charge.metadata).toEqual({ ledgerCount: 1, invalidLedger: 'NOT_CHECKED' });
    expect(charge.ledger.records).toHaveLength(1);
    expect(charge.ledger.validate.errors[0]).toContain('belongs to another business');
  });

  it('is not regenerated with the settings of the wrong business', async () => {
    const { data } = await execute(
      `mutation ($ids: [UUID!]!) {
        regenerateLedgerRecords(chargeIds: $ids) { __typename ... on CommonError { message } }
      }`,
      { ids: [OTHER_CHARGE] },
      [OWNER_ID, OTHER_OWNER_ID],
    );
    expect(data.regenerateLedgerRecords[0].message).toContain('belongs to another business');
    expect(
      await sql(`SELECT owner_id FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
        OTHER_CHARGE,
      ]),
    ).toEqual([{ owner_id: OTHER_OWNER_ID }]);
  });
});
