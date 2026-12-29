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
import { queryPastLedgerLockTrigger } from './helpers/locked-ledger-records.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';

/**
 * `mergeCharges`, `mergeBusinesses` and the ledger lock, through the real application and a real
 * database (#5742, bugs 1 and 2).
 *
 * The rule: a merge must not create, change or delete a locked ledger record. A record is locked
 * when it is dated (invoice or value date) on or before the owner's ledger lock date, or carries
 * the `locked` flag. A merge of charges moves the records of the merged charges to the base
 * charge; a merge of businesses rewrites the records that name a merged business. In both, the
 * records of the side that is kept are not written, so the direction of a merge decides whether
 * it is allowed. All data here is made up.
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
 * carries the `locked` flag, as `lockLedgerRecords` leaves it, unless `locked` says otherwise.
 */
async function seedRecord(
  chargeId: string,
  entityId: string,
  date: string,
  { valueDate = date, locked = date <= LOCK_DATE }: { valueDate?: string; locked?: boolean } = {},
): Promise<string> {
  const { rows } = await withSuperuserClient(client =>
    client.query<{ id: string }>(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, currency, invoice_date, value_date, description, credit_entity1,
          credit_local_amount1, locked)
       VALUES ($1, $2, 'ILS', $3, $4, 'merge-ledger-lock', $5, 100, $6)
       RETURNING id`,
      [OWNER_ID, chargeId, date, valueDate, entityId, locked],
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
      const sql = `DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`;
      await (table === 'ledger_records'
        ? queryPastLedgerLockTrigger(client, sql, [OWNER_ID])
        : client.query(sql, [OWNER_ID]));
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
    await ensureUserAccount(client, USER_ID);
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

type AuditEntry = { user_id: string | null; entity_id: string; details: Record<string, unknown> };

async function mergeAuditEntries(): Promise<AuditEntry[]> {
  const { rows } = await withSuperuserClient(client =>
    client.query<AuditEntry>(
      `SELECT user_id, entity_id, details FROM ${qualifyTable('audit_logs')}
       WHERE business_id = $1 AND action = 'BUSINESSES_MERGED'
       ORDER BY created_at`,
      [OWNER_ID],
    ),
  );
  return rows;
}

/** Refused by the ledger lock, with a message that says `says`. */
function expectLockRefusal(result: GraphQLResponse, says: string) {
  expect(result.errors).toHaveLength(1);
  const [error] = result.errors!;
  expect(error.extensions?.code).toBe('LEDGER_LOCK_ERROR');
  expect(error.message).toContain('has locked ledger records');
  expect(error.message).toContain(says);
  // a flagged record stays locked after a reopen, so the message must not offer one
  expect(error.message).not.toMatch(/reopen|unlock/i);
}

/**
 * Runs `mutate` while another session holds the admin-context row as `moveLedgerLock` does and
 * then locks the ledger: the mutation started while the ledger was open, and must see the lock.
 */
async function whileTheLedgerGetsLocked(mutate: () => Promise<GraphQLResponse>) {
  const holder = await db.getPool().connect();
  try {
    await holder.query('BEGIN');
    await holder.query(
      `SELECT ledger_lock FROM ${qualifyTable('businesses_admin')} WHERE id = $1 FOR UPDATE`,
      [OWNER_ID],
    );
    let settled = false;
    const pending = mutate().finally(() => {
      settled = true;
    });
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(settled).toBe(false);
    await holder.query(
      `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`,
      [LOCK_DATE, OWNER_ID],
    );
    await holder.query('COMMIT');
    return await pending;
  } finally {
    await holder.query('ROLLBACK').catch(() => undefined);
    holder.release();
  }
}

describe('mergeCharges', () => {
  /** Two charges, each with one record on the given date; returns the ids. */
  async function twoCharges(baseDate: string | null, mergedDate: string | null) {
    const entity = await seedBusiness(SUPPLIERS);
    const [base, merged] = [await seedCharge(), await seedCharge()];
    const baseRecord = baseDate ? await seedRecord(base, entity, baseDate) : null;
    const mergedRecord = mergedDate ? await seedRecord(merged, entity, mergedDate) : null;
    return { entity, base, merged, baseRecord, mergedRecord };
  }

  async function expectNothingMerged(charges: { merged: string; mergedRecord: string | null }) {
    expect(await exists('charges', charges.merged)).toBe(true);
    if (charges.mergedRecord) {
      expect((await storedRecord(charges.mergedRecord)).charge_id).toBe(charges.merged);
    }
  }

  it('merges two charges of the open period', async () => {
    const charges = await twoCharges(OPEN_DATE, '2025-03-01');

    const result = await mergeCharges(charges.base, [charges.merged]);

    expect(result.errors).toBeUndefined();
    expect(result.data?.mergeCharges).toEqual({ __typename: 'MergeChargeSuccessfulResult' });
    expect((await storedRecord(charges.mergedRecord!)).charge_id).toBe(charges.base);
    expect(await exists('charges', charges.merged)).toBe(false);
  });

  it('merges charges with old records when the ledger was never locked', async () => {
    await setLedgerLock(null);
    const entity = await seedBusiness(SUPPLIERS);
    const [base, merged] = [await seedCharge(), await seedCharge()];
    const record = await seedRecord(merged, entity, LOCKED_DATE, { locked: false });

    const result = await mergeCharges(base, [merged]);

    expect(result.errors).toBeUndefined();
    expect((await storedRecord(record)).charge_id).toBe(base);
  });

  it('refuses to merge away a charge with a locked record, and names the direction that works', async () => {
    const charges = await twoCharges(null, LOCKED_DATE);

    const result = await mergeCharges(charges.base, [charges.merged]);

    expectLockRefusal(result, `Charge ID="${charges.merged}"`);
    expect(result.errors![0].message).toContain('Make it the base charge');
    expect(result.errors![0].extensions?.chargeIds).toEqual([charges.merged]);
    expect(result.errors![0].extensions?.ledgerLock).toBe(LOCK_DATE);
    await expectNothingMerged(charges);
  });

  it('merges a charge with no ledger records into a charge with locked records, which stay untouched', async () => {
    const charges = await twoCharges(LOCKED_DATE, null);

    const result = await mergeCharges(charges.base, [charges.merged]);

    expect(result.errors).toBeUndefined();
    expect(result.data?.mergeCharges).toEqual({ __typename: 'MergeChargeSuccessfulResult' });
    expect((await storedRecord(charges.baseRecord!)).charge_id).toBe(charges.base);
    expect(await exists('charges', charges.merged)).toBe(false);
  });

  it('refuses when both charges have locked records', async () => {
    const charges = await twoCharges(LOCKED_DATE, '2024-03-01');

    const result = await mergeCharges(charges.base, [charges.merged]);

    expectLockRefusal(result, 'these charges cannot be merged');
    await expectNothingMerged(charges);
  });

  it('refuses a locked charge into an open one that has records, and names the direction that works', async () => {
    const charges = await twoCharges(OPEN_DATE, LOCKED_DATE);

    const result = await mergeCharges(charges.base, [charges.merged]);

    expectLockRefusal(result, 'Make it the base charge');
    await expectNothingMerged(charges);
  });

  it('merges open-period records into a charge with locked records, which stay untouched', async () => {
    const charges = await twoCharges(LOCKED_DATE, OPEN_DATE);

    const result = await mergeCharges(charges.base, [charges.merged]);

    expect(result.errors).toBeUndefined();
    expect(result.data?.mergeCharges).toEqual({ __typename: 'MergeChargeSuccessfulResult' });
    expect((await storedRecord(charges.baseRecord!)).charge_id).toBe(charges.base);
    expect((await storedRecord(charges.mergedRecord!)).charge_id).toBe(charges.base);
    expect(await exists('charges', charges.merged)).toBe(false);
  });

  it('counts a record dated exactly on the lock date as locked', async () => {
    const charges = await twoCharges(null, LOCK_DATE);

    expectLockRefusal(await mergeCharges(charges.base, [charges.merged]), 'Make it the base');
    await expectNothingMerged(charges);
  });

  it('counts a record whose value date alone is in the locked period', async () => {
    const entity = await seedBusiness(SUPPLIERS);
    const [base, merged] = [await seedCharge(), await seedCharge()];
    const mergedRecord = await seedRecord(merged, entity, '2025-01-05', {
      valueDate: '2024-12-30',
      locked: false,
    });

    expectLockRefusal(await mergeCharges(base, [merged]), 'Make it the base');
    await expectNothingMerged({ merged, mergedRecord });
  });

  it('counts a flagged record after the ledger was reopened to before its date', async () => {
    const charges = await twoCharges(null, LOCKED_DATE);
    await setLedgerLock('2023-12-31');

    expectLockRefusal(await mergeCharges(charges.base, [charges.merged]), 'Make it the base');
    await expectNothingMerged(charges);
  });

  it('sees a ledger lock that lands while the merge waits for it', async () => {
    await setLedgerLock(null);
    const entity = await seedBusiness(SUPPLIERS);
    const [base, merged] = [await seedCharge(), await seedCharge()];
    const mergedRecord = await seedRecord(merged, entity, LOCKED_DATE, { locked: false });

    const result = await whileTheLedgerGetsLocked(() => mergeCharges(base, [merged]));

    expectLockRefusal(result, 'Make it the base');
    await expectNothingMerged({ merged, mergedRecord });
  });
});

describe('mergeBusinesses', () => {
  async function expectNothingMerged(duplicate: string, record: string) {
    expect((await storedRecord(record)).credit_entity1).toBe(duplicate);
    expect(await exists('financial_entities', duplicate)).toBe(true);
    expect(await exists('businesses', duplicate)).toBe(true);
    expect(await mergeAuditEntries()).toEqual([]);
  }

  it('merges a duplicate whose records are all after the lock date, and logs it', async () => {
    const [target, duplicate] = [await seedBusiness(CUSTOMERS), await seedBusiness(SUPPLIERS)];
    const record = await seedRecord(await seedCharge(), duplicate, OPEN_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    expect(result.errors).toBeUndefined();
    expect(result.data?.mergeBusinesses).toEqual({ id: target });
    expect((await storedRecord(record)).credit_entity1).toBe(target);
    expect(await exists('financial_entities', duplicate)).toBe(false);
    expect(await mergeAuditEntries()).toEqual([
      {
        user_id: USER_ID,
        entity_id: target,
        details: {
          target: { id: target, name: expect.any(String) },
          merged: [{ id: duplicate, name: expect.any(String) }],
        },
      },
    ]);
  });

  it('merges an empty duplicate into a business with locked records, which stay untouched', async () => {
    const [target, duplicate] = [await seedBusiness(SUPPLIERS), await seedBusiness(SUPPLIERS)];
    const lockedRecord = await seedRecord(await seedCharge(), target, LOCKED_DATE);
    const openRecord = await seedRecord(await seedCharge(), duplicate, OPEN_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    expect(result.errors).toBeUndefined();
    expect((await storedRecord(lockedRecord)).credit_entity1).toBe(target);
    expect((await storedRecord(openRecord)).credit_entity1).toBe(target);
    expect(await exists('financial_entities', duplicate)).toBe(false);
    expect(await mergeAuditEntries()).toHaveLength(1);
  });

  it('refuses to merge away a business with a locked record, and names the direction that works', async () => {
    const [target, duplicate] = [await seedBusiness(CUSTOMERS), await seedBusiness(SUPPLIERS)];
    const lockedRecord = await seedRecord(await seedCharge(), duplicate, LOCKED_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    expectLockRefusal(result, `merge-ledger-lock business ${duplicate.slice(0, 8)}`);
    expect(result.errors![0].message).toContain('Keep it as the target');
    expect(result.errors![0].extensions?.financialEntityIds).toEqual([duplicate]);
    expect(result.errors![0].extensions?.ledgerLock).toBe(LOCK_DATE);
    await expectNothingMerged(duplicate, lockedRecord);
  });

  it('refuses it also when the two businesses share sort code and IRS code', async () => {
    const [target, duplicate] = [
      await seedBusiness(SUPPLIERS, 2000),
      await seedBusiness(SUPPLIERS, 2000),
    ];
    const lockedRecord = await seedRecord(await seedCharge(), duplicate, LOCKED_DATE);

    expectLockRefusal(await mergeBusinesses(target, [duplicate]), 'Keep it as the target');
    await expectNothingMerged(duplicate, lockedRecord);
  });

  it('refuses when both businesses have locked records', async () => {
    const [target, duplicate] = [await seedBusiness(SUPPLIERS), await seedBusiness(SUPPLIERS)];
    await seedRecord(await seedCharge(), target, LOCKED_DATE);
    const lockedRecord = await seedRecord(await seedCharge(), duplicate, LOCKED_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    expectLockRefusal(result, 'these businesses cannot be merged');
    await expectNothingMerged(duplicate, lockedRecord);
  });

  it('refuses the whole merge when one of several duplicates has a locked record', async () => {
    const [target, open, locked] = [
      await seedBusiness(SUPPLIERS),
      await seedBusiness(SUPPLIERS),
      await seedBusiness(SUPPLIERS),
    ];
    const openRecord = await seedRecord(await seedCharge(), open, OPEN_DATE);
    const lockedRecord = await seedRecord(await seedCharge(), locked, LOCKED_DATE);

    const result = await mergeBusinesses(target, [open, locked]);

    expectLockRefusal(result, `business ${locked.slice(0, 8)}`);
    expect((await storedRecord(openRecord)).credit_entity1).toBe(open);
    await expectNothingMerged(locked, lockedRecord);
  });

  it('counts a record dated exactly on the lock date as locked', async () => {
    const [target, duplicate] = [await seedBusiness(SUPPLIERS), await seedBusiness(SUPPLIERS)];
    const record = await seedRecord(await seedCharge(), duplicate, LOCK_DATE);

    expectLockRefusal(await mergeBusinesses(target, [duplicate]), 'Keep it as the target');
    await expectNothingMerged(duplicate, record);
  });

  it('counts a record whose value date alone is in the locked period', async () => {
    const [target, duplicate] = [await seedBusiness(SUPPLIERS), await seedBusiness(SUPPLIERS)];
    const record = await seedRecord(await seedCharge(), duplicate, '2025-01-05', {
      valueDate: '2024-12-30',
      locked: false,
    });

    expectLockRefusal(await mergeBusinesses(target, [duplicate]), 'Keep it as the target');
    await expectNothingMerged(duplicate, record);
  });

  it('counts a flagged record after the ledger was reopened to before its date', async () => {
    const [target, duplicate] = [await seedBusiness(SUPPLIERS), await seedBusiness(SUPPLIERS)];
    const record = await seedRecord(await seedCharge(), duplicate, LOCKED_DATE);
    await setLedgerLock('2023-12-31');

    expectLockRefusal(await mergeBusinesses(target, [duplicate]), 'Keep it as the target');
    await expectNothingMerged(duplicate, record);
  });

  it('merges businesses with old records when the ledger was never locked', async () => {
    await setLedgerLock(null);
    const [target, duplicate] = [await seedBusiness(SUPPLIERS), await seedBusiness(SUPPLIERS)];
    const record = await seedRecord(await seedCharge(), duplicate, LOCKED_DATE, { locked: false });

    const result = await mergeBusinesses(target, [duplicate]);

    expect(result.errors).toBeUndefined();
    expect((await storedRecord(record)).credit_entity1).toBe(target);
  });

  it('sees a ledger lock that lands while the merge waits for it', async () => {
    await setLedgerLock(null);
    const [target, duplicate] = [await seedBusiness(SUPPLIERS), await seedBusiness(SUPPLIERS)];
    const record = await seedRecord(await seedCharge(), duplicate, LOCKED_DATE, { locked: false });

    const result = await whileTheLedgerGetsLocked(() => mergeBusinesses(target, [duplicate]));

    expectLockRefusal(result, 'Keep it as the target');
    await expectNothingMerged(duplicate, record);
  });

  it('merges into a target that has no stored suggestion data', async () => {
    const [target, duplicate] = [
      await seedBusiness(SUPPLIERS, null, null),
      await seedBusiness(SUPPLIERS),
    ];
    const record = await seedRecord(await seedCharge(), duplicate, OPEN_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    expect(result.errors).toBeUndefined();
    expect((await storedRecord(record)).credit_entity1).toBe(target);
    expect(await exists('financial_entities', duplicate)).toBe(false);
  });

  it('changes nothing when it fails', async () => {
    // suggestion data the target cannot be merged with: found before anything is written
    const [target, duplicate] = [
      await seedBusiness(SUPPLIERS, null, '{"unknownKey": true}'),
      await seedBusiness(SUPPLIERS),
    ];
    const record = await seedRecord(await seedCharge(), duplicate, OPEN_DATE);

    const result = await mergeBusinesses(target, [duplicate]);

    expect(result.errors).toHaveLength(1);
    await expectNothingMerged(duplicate, record);
  });

  it('refuses to merge a business into itself', async () => {
    const target = await seedBusiness(SUPPLIERS);
    const record = await seedRecord(await seedCharge(), target, OPEN_DATE);

    const result = await mergeBusinesses(target, [target]);

    expect(result.errors).toHaveLength(1);
    await expectNothingMerged(target, record);
  });
});
