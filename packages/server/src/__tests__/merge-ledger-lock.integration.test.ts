import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * `mergeCharges`, `mergeBusinesses` and the ledger lock, through the real application and a real
 * database (#5742, bugs 1 and 2).
 *
 * A locked ledger record must stay as it was reported: on its charge, and posting to the accounts
 * it posted to. Merging charges moves records between charges, and merging businesses rewrites
 * the debit and credit entities of records, so both have to respect the lock. All data here is
 * made up.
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
                throw new Error(`${String(key)} is stubbed in the merge ledger lock test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'merge-ledger-lock-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'merge-ledger-lock-user');

const LOCK_DATE = '2024-12-31';
const LOCKED_DATE = '2024-06-30';
const OPEN_DATE = '2025-02-01';

/** Two sort codes of the owner: a merge across them moves a record to another report line. */
const SUPPLIERS = 9201;
const CUSTOMERS = 9202;

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute(query: string, variables: Record<string, unknown>): Promise<GraphQLResponse> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse;
}

const mergeCharges = (base: string, merged: string[]) =>
  execute(
    /* GraphQL */ `
      mutation ($base: UUID!, $merged: [UUID!]!) {
        mergeCharges(baseChargeID: $base, chargeIdsToMerge: $merged) {
          __typename
          ... on CommonError {
            message
          }
        }
      }
    `,
    { base, merged },
  );

const mergeBusinesses = (target: string, merged: string[]) =>
  execute(
    /* GraphQL */ `
      mutation ($target: UUID!, $merged: [UUID!]!) {
        mergeBusinesses(targetBusinessId: $target, businessIdsToMerge: $merged) {
          id
        }
      }
    `,
    { target, merged },
  );

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

const setLedgerLock = (date: string | null) =>
  withSuperuserClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`, [
      date,
      OWNER_ID,
    ]),
  );

async function seedCharge(): Promise<string> {
  const chargeId = randomUUID();
  await withSuperuserClient(client =>
    client.query(`INSERT INTO ${qualifyTable('charges')} (id, owner_id) VALUES ($1, $2)`, [
      chargeId,
      OWNER_ID,
    ]),
  );
  return chargeId;
}

async function seedBusiness(
  sortCode: number,
  irsCode: number | null = null,
  suggestionData: string | null = '{}',
): Promise<string> {
  const id = randomUUID();
  await withSuperuserClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code, irs_code)
       VALUES ($1, $2, 'business', $3, $4, $5)`,
      [id, `merge-ledger-lock business ${id.slice(0, 8)}`, OWNER_ID, sortCode, irsCode],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, suggestion_data)
       VALUES ($1, 'ISR', $2, $3)`,
      [id, OWNER_ID, suggestionData],
    );
  });
  return id;
}

/**
 * A ledger record of the owner that credits `entityId`. A record dated on or before the lock date
 * carries the `locked` flag, as `lockLedgerRecords` leaves it.
 */
async function seedRecord(chargeId: string, entityId: string, date: string): Promise<string> {
  const { rows } = await withSuperuserClient(client =>
    client.query<{ id: string }>(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, currency, invoice_date, value_date, description, credit_entity1,
          credit_local_amount1, locked)
       VALUES ($1, $2, 'ILS', $3, $3, 'merge-ledger-lock', $4, 100, $5)
       RETURNING id`,
      [OWNER_ID, chargeId, date, entityId, date <= LOCK_DATE],
    ),
  );
  return rows[0].id;
}

type StoredRecord = { charge_id: string; credit_entity1: string | null };

async function storedRecord(id: string): Promise<StoredRecord> {
  const { rows } = await withSuperuserClient(client =>
    client.query<StoredRecord>(
      `SELECT charge_id, credit_entity1 FROM ${qualifyTable('ledger_records')} WHERE id = $1`,
      [id],
    ),
  );
  return rows[0];
}

async function exists(table: string, id: string): Promise<boolean> {
  const { rowCount } = await withSuperuserClient(client =>
    client.query(`SELECT 1 FROM ${qualifyTable(table)} WHERE id = $1`, [id]),
  );
  return rowCount === 1;
}

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeData(includingOwner: boolean) {
  await withSuperuserClient(async client => {
    for (const table of ['ledger_records', 'charges']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
    }
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('businesses')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = $1 AND id <> $1`,
      [OWNER_ID],
    );
    if (!includingOwner) {
      return;
    }
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      USER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER_ID]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OWNER_ID,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeData(true);

  await withSuperuserClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Merge ledger lock owner', 'business', NULL)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
      [OWNER_ID],
    );
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );
    for (const key of [SUPPLIERS, CUSTOMERS]) {
      await client.query(
        `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id, default_irs_code)
         VALUES ($1, $2, $3, 1000)`,
        [key, `sort code ${key}`, OWNER_ID],
      );
    }
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(async () => {
  await removeData(false);
  await setLedgerLock(LOCK_DATE);
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeData(true);
  await db.close();
});

/** The merge did not report success, whichever way the refusal is delivered. */
function expectChargeMergeRefused(result: GraphQLResponse) {
  const typename = (result.data?.mergeCharges as { __typename?: string } | undefined)?.__typename;
  expect(result.errors?.length || typename === 'CommonError').toBeTruthy();
}

describe('mergeCharges', () => {
  it('merges two charges of the open period (control)', async () => {
    const entity = await seedBusiness(SUPPLIERS);
    const [base, merged] = [await seedCharge(), await seedCharge()];
    await seedRecord(base, entity, OPEN_DATE);
    const record = await seedRecord(merged, entity, '2025-03-01');

    const result = await mergeCharges(base, [merged]);

    expect(result.errors).toBeUndefined();
    expect(result.data?.mergeCharges).toEqual({ __typename: 'MergeChargeSuccessfulResult' });
    expect((await storedRecord(record)).charge_id).toBe(base);
    expect(await exists('charges', merged)).toBe(false);
  });

  it('does not move a locked record into a charge of the open period', async () => {
    const entity = await seedBusiness(SUPPLIERS);
    const [openBase, lockedCharge] = [await seedCharge(), await seedCharge()];
    await seedRecord(openBase, entity, OPEN_DATE);
    const lockedRecord = await seedRecord(lockedCharge, entity, LOCKED_DATE);

    const result = await mergeCharges(openBase, [lockedCharge]);

    // The locked record stays on its charge, and the charge is not deleted.
    expect((await storedRecord(lockedRecord)).charge_id).toBe(lockedCharge);
    expect(await exists('charges', lockedCharge)).toBe(true);
    expectChargeMergeRefused(result);
  });

  it('does not move open-period records into a locked charge, where they could never be regenerated', async () => {
    const entity = await seedBusiness(SUPPLIERS);
    const [lockedBase, openCharge] = [await seedCharge(), await seedCharge()];
    await seedRecord(lockedBase, entity, LOCKED_DATE);
    const openRecord = await seedRecord(openCharge, entity, OPEN_DATE);

    const result = await mergeCharges(lockedBase, [openCharge]);

    expect((await storedRecord(openRecord)).charge_id).toBe(openCharge);
    expect(await exists('charges', openCharge)).toBe(true);
    expectChargeMergeRefused(result);
  });
});

describe('mergeBusinesses', () => {
  it('merges a duplicate whose records are all after the lock date (control)', async () => {
    const [target, duplicate] = [await seedBusiness(CUSTOMERS), await seedBusiness(SUPPLIERS)];
    const record = await seedRecord(await seedCharge(), duplicate, OPEN_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    expect(result.errors).toBeUndefined();
    expect((await storedRecord(record)).credit_entity1).toBe(target);
    expect(await exists('financial_entities', duplicate)).toBe(false);
  });

  it('does not rewrite a locked record onto a business under another sort code', async () => {
    const [target, duplicate] = [await seedBusiness(CUSTOMERS), await seedBusiness(SUPPLIERS)];
    const lockedRecord = await seedRecord(await seedCharge(), duplicate, LOCKED_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    // The locked year's trial balance still shows the amount under SUPPLIERS.
    expect((await storedRecord(lockedRecord)).credit_entity1).toBe(duplicate);
    expect(await exists('financial_entities', duplicate)).toBe(true);
    expect(result.errors).toHaveLength(1);
  });

  it('does not rewrite a locked record onto a business with another IRS code', async () => {
    const [target, duplicate] = [
      await seedBusiness(SUPPLIERS, 2000),
      await seedBusiness(SUPPLIERS, 3000),
    ];
    const lockedRecord = await seedRecord(await seedCharge(), duplicate, LOCKED_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    // The locked year's form 6111 still shows the amount on line 3000.
    expect((await storedRecord(lockedRecord)).credit_entity1).toBe(duplicate);
    expect(await exists('financial_entities', duplicate)).toBe(true);
    expect(result.errors).toHaveLength(1);
  });

  it('changes nothing when it fails: the steps are one transaction', async () => {
    await setLedgerLock(null);
    // A target with no stored suggestion data makes the merge fail at its last step today.
    const [target, duplicate] = [
      await seedBusiness(SUPPLIERS, null, null),
      await seedBusiness(SUPPLIERS),
    ];
    const record = await seedRecord(await seedCharge(), duplicate, OPEN_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    // Either it succeeds, or it fails and leaves everything as it was.
    const merged = (await storedRecord(record)).credit_entity1 === target;
    expect(merged).toBe(!result.errors);
    expect(await exists('financial_entities', duplicate)).toBe(!merged);
  });
});
