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
import { agentPlugins } from '../plugins/agent-plugins.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The classification of a business or tax category and the ledger lock, through the real
 * application and a real database: `updateBusiness`, `batchUpdateBusinesses` and
 * `updateTaxCategory`.
 *
 * The reports of every year are computed from the current classification of the entities their
 * ledger records post to. A change to it is refused when ledger records on or before the owner's
 * ledger lock date post to the entity, and is written to the audit log when it goes through. All
 * data here is made up.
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
                throw new Error(`${String(key)} is stubbed in the entity classification lock test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'entity-classification-lock-owner');
const OTHER_OWNER_ID = makeUUID('business', 'entity-classification-lock-other-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'entity-classification-lock-user');
const OWNERS = [OWNER_ID, OTHER_OWNER_ID];

const LOCK_DATE = '2024-12-31';
const AGENT_HEADERS = { 'x-agent-client': 'mcp/test; client=vitest' };

/** The sort code every entity starts under, and the one the tests move them to. */
const FROM = 9201;
const TO = 9202;
/** A sort code with a tax treatment: the tax computation reads the tax-excluded flag under it. */
const TREATED = 9203;
const SORT_CODES = [FROM, TO, TREATED];

type EntityKey =
  // tax categories
  | 'open' // a record after the lock date only
  | 'locked' // a record before the lock date
  | 'onLockDate' // a record exactly on the lock date
  | 'valueDateOnly' // a record invoiced after the lock date, with a value date before it
  | 'otherOwnersRecords' // a locked record, but of another owner
  | 'severalYears' // records in 2022, 2023 and 2024; the first on the first day of the books
  | 'unused' // no record at all, as an entity created today
  // tax categories under the sort code that has a tax treatment
  | 'treatedOpen' // a record after the lock date only
  | 'treatedLocked' // a record before the lock date
  // businesses
  | 'businessOpen'
  | 'businessLocked'
  | 'businessLockedEarlier'
  | 'businessUnused';

const ids = {} as Record<EntityKey, string>;

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function run(
  query: string,
  variables: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<GraphQLResponse> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse;
}

const updateTaxCategory = (
  key: EntityKey,
  fields: Record<string, unknown>,
  headers?: Record<string, string>,
) =>
  run(
    /* GraphQL */ `
      mutation ($id: UUID!, $fields: UpdateTaxCategoryInput!) {
        updateTaxCategory(taxCategoryId: $id, fields: $fields) {
          __typename
          ... on TaxCategory {
            id
          }
          ... on CommonError {
            message
          }
        }
      }
    `,
    { id: ids[key], fields },
    headers,
  );

const updateBusiness = (key: EntityKey, fields: Record<string, unknown>) =>
  run(
    /* GraphQL */ `
      mutation ($id: UUID!, $ownerId: UUID!, $fields: UpdateBusinessInput!) {
        updateBusiness(businessId: $id, ownerId: $ownerId, fields: $fields) {
          __typename
          ... on LtdFinancialEntity {
            id
          }
          ... on CommonError {
            message
          }
        }
      }
    `,
    { id: ids[key], ownerId: OWNER_ID, fields },
  );

const batchUpdateBusinesses = (keys: EntityKey[], fields: Record<string, unknown>) =>
  run(
    /* GraphQL */ `
      mutation ($ids: [UUID!]!, $fields: BatchUpdateBusinessInput!) {
        batchUpdateBusinesses(businessIds: $ids, fields: $fields) {
          id
        }
      }
    `,
    { ids: keys.map(key => ids[key]), fields },
  );

/** Reopens the ledger through the API, as step 8 of the annual audit screen does. */
const unlockLedger = (date: string, headers?: Record<string, string>) =>
  run(
    /* GraphQL */ `
      mutation ($date: TimelessDate!) {
        unlockLedger(date: $date, reason: "reclassify an entity")
      }
    `,
    { date },
    headers,
  );

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

type StoredEntity = { name: string; sort_code: number | null; irs_code: number | null };

async function storedTaxExcluded(key: EntityKey): Promise<boolean> {
  const { rows } = await withSuperuserClient(client =>
    client.query<{ tax_excluded: boolean | null }>(
      `SELECT tax_excluded FROM ${qualifyTable('tax_categories')} WHERE id = $1`,
      [ids[key]],
    ),
  );
  return !!rows[0].tax_excluded;
}

async function stored(key: EntityKey): Promise<StoredEntity> {
  const { rows } = await withSuperuserClient(client =>
    client.query<StoredEntity>(
      `SELECT name, sort_code, irs_code FROM ${qualifyTable('financial_entities')} WHERE id = $1`,
      [ids[key]],
    ),
  );
  return rows[0];
}

type PastValue = {
  field: string;
  until_year: number;
  int_value: number | null;
  bool_value: boolean | null;
};

/** What the entity was classified as in earlier tax years, oldest first. */
async function pastValues(key: EntityKey): Promise<PastValue[]> {
  const { rows } = await withSuperuserClient(client =>
    client.query<PastValue>(
      `SELECT field, until_year, int_value, bool_value
       FROM ${qualifyTable('financial_entity_classification_history')}
       WHERE financial_entity_id = $1 ORDER BY field, until_year`,
      [ids[key]],
    ),
  );
  return rows;
}

type AuditEntry = {
  user_id: string | null;
  entity: string;
  entity_id: string;
  details: Record<string, unknown>;
};

async function auditEntries(): Promise<AuditEntry[]> {
  const { rows } = await withSuperuserClient(client =>
    client.query<AuditEntry>(
      `SELECT user_id, entity, entity_id, details FROM ${qualifyTable('audit_logs')}
       WHERE business_id = $1 AND action = 'FINANCIAL_ENTITY_CLASSIFICATION_CHANGED'
       ORDER BY created_at`,
      [OWNER_ID],
    ),
  );
  return rows;
}

/** Stores an own IRS code directly, as an older version did for a copy of the default. */
const storeIrsCode = (key: EntityKey, irsCode: number) =>
  withSuperuserClient(client =>
    client.query(`UPDATE ${qualifyTable('financial_entities')} SET irs_code = $1 WHERE id = $2`, [
      irsCode,
      ids[key],
    ]),
  );

const setLedgerLock = (date: string | null, ownerId = OWNER_ID) =>
  withSuperuserClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`, [
      date,
      ownerId,
    ]),
  );

/** Back to the seeded state: every entity under its sort code with its seeded name, the lock on, an empty log. */
async function reset() {
  await withSuperuserClient(async client => {
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')}
       SET sort_code = CASE WHEN id = ANY($3) THEN $4::int ELSE $2::int END,
           irs_code = NULL,
           name = 'entity-classification-lock ' || id
       WHERE owner_id = ANY($1) AND id <> ALL($1)`,
      [OWNERS, FROM, [ids.treatedOpen, ids.treatedLocked], TREATED],
    );
    await client.query(
      `UPDATE ${qualifyTable('tax_categories')} SET tax_excluded = FALSE WHERE owner_id = ANY($1)`,
      [OWNERS],
    );
    await client.query(
      `UPDATE ${qualifyTable('sort_codes')}
       SET tax_treatment = CASE WHEN key = $2 THEN 'RESERVES' END::${qualifyTable('sort_code_tax_treatment')}
       WHERE owner_id = ANY($1)`,
      [OWNERS, TREATED],
    );
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entity_classification_history')} WHERE owner_id = ANY($1)`,
      [OWNERS],
    );
  });
  await setLedgerLock(LOCK_DATE);
}

async function seedOwner(client: PoolClient, id: string, name: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [id, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
    [id],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [id],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
    [id],
  );
  await copyAdminContext(client, SEEDED_ADMIN_ID, id);
}

/** A tax category or business of `ownerId` under the sort code FROM. Returns its id. */
async function seedEntity(
  client: PoolClient,
  ownerId: string,
  type: 'tax_category' | 'business',
): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, `entity-classification-lock ${id}`, type, ownerId, FROM],
  );
  if (type === 'tax_category') {
    await client.query(
      `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
      [id, ownerId],
    );
  } else {
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
      [id, ownerId],
    );
  }
  return id;
}

/** A ledger record of `ownerId` that credits `entityId`. */
async function seedRecord(
  client: PoolClient,
  ownerId: string,
  chargeId: string,
  entityId: string,
  invoiceDate: string,
  valueDate = invoiceDate,
) {
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, currency, invoice_date, value_date, description, credit_entity1)
     VALUES ($1, $2, 'ILS', $3, $4, 'entity-classification-lock', $5)`,
    [ownerId, chargeId, invoiceDate, valueDate, entityId],
  );
}

async function seedCharge(client: PoolClient, ownerId: string): Promise<string> {
  const chargeId = randomUUID();
  await client.query(`INSERT INTO ${qualifyTable('charges')} (id, owner_id) VALUES ($1, $2)`, [
    chargeId,
    ownerId,
  ]);
  return chargeId;
}

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeOwners() {
  await withSuperuserClient(async client => {
    // Every owner's ledger records go first: one owner's records point at the other's entity.
    for (const table of ['ledger_records', 'charges', 'tax_categories']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [OWNERS]);
    }
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('businesses')} WHERE owner_id = ANY($1) AND id <> ALL($1)`,
      [OWNERS],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('financial_entities')} WHERE owner_id = ANY($1) AND id <> ALL($1)`,
      [OWNERS],
    );
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      USER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [OWNERS],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [OWNERS]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      OWNERS,
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwners();

  await withSuperuserClient(async client => {
    await seedOwner(client, OWNER_ID, 'Entity classification lock owner');
    await seedOwner(client, OTHER_OWNER_ID, 'Entity classification lock other owner');
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );

    for (const ownerId of OWNERS) {
      for (const key of SORT_CODES) {
        await client.query(
          `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id, default_irs_code)
           VALUES ($1, $2, $3, 1000)`,
          [key, `sort code ${key}`, ownerId],
        );
      }
    }

    const charge = await seedCharge(client, OWNER_ID);
    const entity = async (
      key: EntityKey,
      type: 'tax_category' | 'business',
      ...recordDates: Array<string | [invoiceDate: string, valueDate: string]>
    ) => {
      ids[key] = await seedEntity(client, OWNER_ID, type);
      for (const dates of recordDates) {
        const [invoiceDate, valueDate] = typeof dates === 'string' ? [dates, dates] : dates;
        await seedRecord(client, OWNER_ID, charge, ids[key], invoiceDate, valueDate);
      }
    };

    await entity('open', 'tax_category', '2025-01-01');
    await entity('locked', 'tax_category', '2024-06-30');
    await entity('onLockDate', 'tax_category', LOCK_DATE);
    await entity('valueDateOnly', 'tax_category', ['2025-01-05', '2024-12-30']);
    await entity('otherOwnersRecords', 'tax_category');
    await entity('severalYears', 'tax_category', '2022-01-01', '2023-05-10', '2024-06-30');
    await entity('unused', 'tax_category');
    await entity('treatedOpen', 'tax_category', '2025-01-01');
    await entity('treatedLocked', 'tax_category', '2024-06-30');
    await entity('businessOpen', 'business', '2025-02-01');
    await entity('businessLocked', 'business', '2024-06-30');
    await entity('businessLockedEarlier', 'business', '2023-03-03');
    await entity('businessUnused', 'business');

    // Another owner's locked record that posts to this owner's entity is not part of this
    // owner's reports.
    const otherCharge = await seedCharge(client, OTHER_OWNER_ID);
    await seedRecord(client, OTHER_OWNER_ID, otherCharge, ids.otherOwnersRecords, '2024-06-30');
  });
  await setLedgerLock(LOCK_DATE, OTHER_OWNER_ID);

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [
      dbCleanupPlugin(),
      ...agentPlugins(transformedSchema, { confirmationSecret: 'entity-classification-lock' }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(reset);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwners();
  await db.close();
});

/**
 * A refusal over the ledger lock: a GraphQL error with its own code, not a `CommonError` result.
 * `reopenTo` is the day before the earliest record the check counted.
 */
function expectRefusal(
  result: GraphQLResponse,
  { keys, what, reopenTo }: { keys: EntityKey[]; what: string; reopenTo: string },
) {
  expect(result.errors).toHaveLength(1);
  const [error] = result.errors!;
  expect(error.extensions?.code).toBe('LEDGER_LOCK_CLASSIFICATION_ERROR');
  // the ids are generated per run, so the order the refusal lists them in is not fixed
  expect([...(error.extensions?.financialEntityIds as string[])].sort()).toEqual(
    keys.map(key => ids[key]).sort(),
  );
  expect(error.extensions?.ledgerLock).toBe(LOCK_DATE);
  expect(error.extensions?.reopenTo).toBe(reopenTo);
  // names the entities, what cannot be changed, the lock date and the way forward
  for (const key of keys) {
    expect(error.message).toContain(`"entity-classification-lock ${ids[key]}"`);
  }
  expect(error.message).toContain(`${what} cannot be changed`);
  expect(error.message).toContain(`locked until ${LOCK_DATE}`);
  expect(error.message).toContain('step 8');
  expect(error.message).toContain('unlockLedger');
  expect(error.message).toContain(`${reopenTo} as the new lock date`);
}

describe('moving a tax category to another sort code', () => {
  it('passes and is logged when the ledger is not locked', async () => {
    await setLedgerLock(null);

    const result = await updateTaxCategory('locked', { sortCode: TO });

    expect(result.errors).toBeUndefined();
    expect(result.data?.updateTaxCategory).toEqual({ __typename: 'TaxCategory', id: ids.locked });
    expect((await stored('locked')).sort_code).toBe(TO);
    expect(await auditEntries()).toEqual([
      {
        user_id: USER_ID,
        entity: 'FinancialEntity',
        entity_id: ids.locked,
        details: {
          name: `entity-classification-lock ${ids.locked}`,
          type: 'tax_category',
          sortCode: { from: FROM, to: TO },
        },
      },
    ]);
  });

  it('passes when its records are all after the lock date', async () => {
    const result = await updateTaxCategory('open', { sortCode: TO });

    expect(result.errors).toBeUndefined();
    expect((await stored('open')).sort_code).toBe(TO);
    expect(await auditEntries()).toHaveLength(1);
  });

  it('passes when it has no records at all, as one created today', async () => {
    const result = await updateTaxCategory('unused', { sortCode: TO });

    expect(result.errors).toBeUndefined();
    expect((await stored('unused')).sort_code).toBe(TO);
  });

  it('is refused when it has a record before the lock date, and writes nothing', async () => {
    const result = await updateTaxCategory('locked', { name: 'Renamed', sortCode: TO });

    expectRefusal(result, { keys: ['locked'], what: 'sort code', reopenTo: '2024-06-29' });
    expect(result.errors?.[0]?.message).toMatch(/^Tax category "/);
    expect(await stored('locked')).toEqual({
      name: `entity-classification-lock ${ids.locked}`,
      sort_code: FROM,
      irs_code: null,
    });
    expect(await auditEntries()).toEqual([]);
  });

  it('counts a record dated exactly on the lock date as locked', async () => {
    const result = await updateTaxCategory('onLockDate', { sortCode: TO });

    expectRefusal(result, { keys: ['onLockDate'], what: 'sort code', reopenTo: '2024-12-30' });
  });

  it('counts a record by its value date as the ledger lock does', async () => {
    const result = await updateTaxCategory('valueDateOnly', { sortCode: TO });

    expectRefusal(result, { keys: ['valueDateOnly'], what: 'sort code', reopenTo: '2024-12-29' });
  });

  it("is not blocked by another owner's locked records", async () => {
    const result = await updateTaxCategory('otherOwnersRecords', { sortCode: TO });

    expect(result.errors).toBeUndefined();
    expect((await stored('otherOwnersRecords')).sort_code).toBe(TO);
  });

  it('passes and is not logged when the update sends the sort code it already has', async () => {
    const result = await updateTaxCategory('locked', { name: 'Renamed', sortCode: FROM });

    expect(result.errors).toBeUndefined();
    expect(await stored('locked')).toEqual({ name: 'Renamed', sort_code: FROM, irs_code: null });
    expect(await auditEntries()).toEqual([]);
  });

  it('leaves other fields of an entity the locked period uses free to change', async () => {
    const result = await updateTaxCategory('locked', { name: 'Renamed', isActive: false });

    expect(result.errors).toBeUndefined();
    expect((await stored('locked')).name).toBe('Renamed');
    expect(await auditEntries()).toEqual([]);
  });
});

describe('an entity used in several locked years', () => {
  it('names the day before its first record, and reopening only the last year is not enough', async () => {
    const refused = await updateTaxCategory('severalYears', { sortCode: TO });
    expectRefusal(refused, { keys: ['severalYears'], what: 'sort code', reopenTo: '2021-12-31' });

    expect((await unlockLedger('2023-12-31')).errors).toBeUndefined();
    const again = await updateTaxCategory('severalYears', { sortCode: TO });

    expect(again.errors?.[0]?.extensions?.ledgerLock).toBe('2023-12-31');
    expect(again.errors?.[0]?.extensions?.reopenTo).toBe('2021-12-31');
    expect((await stored('severalYears')).sort_code).toBe(FROM);
  });

  it('is refused one day short of the stated date, and goes through at exactly that date', async () => {
    expect((await unlockLedger('2022-01-01')).errors).toBeUndefined();
    const refused = await updateTaxCategory('severalYears', { sortCode: TO });
    expect(refused.errors?.[0]?.extensions?.reopenTo).toBe('2021-12-31');

    // unlockLedger takes the stated date as it is
    expect((await unlockLedger('2021-12-31')).errors).toBeUndefined();
    const result = await updateTaxCategory('severalYears', { sortCode: TO });

    expect(result.errors).toBeUndefined();
    expect((await stored('severalYears')).sort_code).toBe(TO);
    expect(await auditEntries()).toHaveLength(1);
  });
});

describe('moving a business to another sort code', () => {
  it('is refused through updateBusiness when it has a record in the locked period', async () => {
    const result = await updateBusiness('businessLocked', { name: 'Renamed', sortCode: TO });

    expectRefusal(result, { keys: ['businessLocked'], what: 'sort code', reopenTo: '2024-06-29' });
    expect(result.errors?.[0]?.message).toMatch(/^Business "/);
    expect(await stored('businessLocked')).toEqual({
      name: `entity-classification-lock ${ids.businessLocked}`,
      sort_code: FROM,
      irs_code: null,
    });
    expect(await auditEntries()).toEqual([]);
  });

  it('passes and is logged through updateBusiness when its records are after the lock date', async () => {
    const result = await updateBusiness('businessOpen', { sortCode: TO });

    expect(result.errors).toBeUndefined();
    expect(result.data?.updateBusiness).toEqual({
      __typename: 'LtdFinancialEntity',
      id: ids.businessOpen,
    });
    expect((await stored('businessOpen')).sort_code).toBe(TO);
    expect((await auditEntries()).map(entry => [entry.entity_id, entry.details.sortCode])).toEqual([
      [ids.businessOpen, { from: FROM, to: TO }],
    ]);
  });

  it('passes through batchUpdateBusinesses when no business of the batch is in the locked period', async () => {
    const result = await batchUpdateBusinesses(['businessOpen', 'businessUnused'], {
      sortCode: TO,
    });

    expect(result.errors).toBeUndefined();
    expect((await stored('businessOpen')).sort_code).toBe(TO);
    expect((await stored('businessUnused')).sort_code).toBe(TO);
    expect(await auditEntries()).toHaveLength(2);
  });

  it('refuses the whole batch, naming every business in the way, and writes none of it', async () => {
    const result = await batchUpdateBusinesses(
      ['businessOpen', 'businessLocked', 'businessUnused', 'businessLockedEarlier'],
      { sortCode: TO },
    );

    // the earliest of their dates: reopening to it frees both
    expectRefusal(result, {
      keys: ['businessLocked', 'businessLockedEarlier'],
      what: 'sort code',
      reopenTo: '2023-03-02',
    });
    expect(result.errors?.[0]?.message).toMatch(/^Businesses "/);
    expect(result.errors?.[0]?.message).toContain('are used by ledger records');
    expect(result.errors?.[0]?.message).toContain('so their sort code cannot be changed');
    for (const key of ['businessOpen', 'businessLocked', 'businessUnused'] as const) {
      expect((await stored(key)).sort_code).toBe(FROM);
    }
    expect(await auditEntries()).toEqual([]);
  });

  it('lets a batch that changes no sort code through for businesses the locked period uses', async () => {
    const result = await batchUpdateBusinesses(['businessLocked', 'businessLockedEarlier'], {
      sortCode: FROM,
      isActive: true,
    });

    expect(result.errors).toBeUndefined();
    expect(await auditEntries()).toEqual([]);
  });
});

describe("a change of a tax category's tax-excluded flag", () => {
  it('passes and is logged when the ledger is not locked', async () => {
    await setLedgerLock(null);

    const result = await updateTaxCategory('treatedLocked', { taxExcluded: true });

    expect(result.errors).toBeUndefined();
    expect(await storedTaxExcluded('treatedLocked')).toBe(true);
    expect(await auditEntries()).toEqual([
      {
        user_id: USER_ID,
        entity: 'FinancialEntity',
        entity_id: ids.treatedLocked,
        details: {
          name: `entity-classification-lock ${ids.treatedLocked}`,
          type: 'tax_category',
          taxExcluded: { from: false, to: true },
        },
      },
    ]);
  });

  it('passes when the records of the category are all after the lock date', async () => {
    const result = await updateTaxCategory('treatedOpen', { taxExcluded: true });

    expect(result.errors).toBeUndefined();
    expect(await storedTaxExcluded('treatedOpen')).toBe(true);
    expect(await auditEntries()).toHaveLength(1);
  });

  it('is refused under a sort code with a tax treatment when a record is before the lock date', async () => {
    const result = await updateTaxCategory('treatedLocked', {
      taxExcluded: true,
      revalueAtYearEnd: true,
    });

    expectRefusal(result, {
      keys: ['treatedLocked'],
      what: 'tax-excluded flag',
      reopenTo: '2024-06-29',
    });
    expect(await storedTaxExcluded('treatedLocked')).toBe(false);
    expect(await auditEntries()).toEqual([]);
  });

  it('is refused when clearing it, too, and goes through once the ledger is reopened to the stated date', async () => {
    await setLedgerLock(null);
    await updateTaxCategory('treatedLocked', { taxExcluded: true });
    await setLedgerLock(LOCK_DATE);

    const refused = await updateTaxCategory('treatedLocked', { taxExcluded: false });
    expectRefusal(refused, {
      keys: ['treatedLocked'],
      what: 'tax-excluded flag',
      reopenTo: '2024-06-29',
    });

    // one day short of the stated date the record is still locked
    expect((await unlockLedger('2024-06-30')).errors).toBeUndefined();
    expect((await updateTaxCategory('treatedLocked', { taxExcluded: false })).errors).toHaveLength(1);
    expect((await unlockLedger('2024-06-29')).errors).toBeUndefined();
    const result = await updateTaxCategory('treatedLocked', { taxExcluded: false });

    expect(result.errors).toBeUndefined();
    expect(await storedTaxExcluded('treatedLocked')).toBe(false);
  });

  it('passes and is logged under a sort code with no tax treatment, where no report reads it', async () => {
    const result = await updateTaxCategory('locked', { taxExcluded: true });

    expect(result.errors).toBeUndefined();
    expect(await storedTaxExcluded('locked')).toBe(true);
    expect((await auditEntries()).map(entry => entry.details.taxExcluded)).toEqual([
      { from: false, to: true },
    ]);
  });

  it('passes and is not logged when the update sends the stored flag', async () => {
    const result = await updateTaxCategory('treatedLocked', {
      taxExcluded: false,
      revalueAtYearEnd: true,
    });

    expect(result.errors).toBeUndefined();
    expect(await auditEntries()).toEqual([]);
  });

  it("is not blocked by another owner's locked records", async () => {
    await withSuperuserClient(client =>
      client.query(
        `UPDATE ${qualifyTable('financial_entities')} SET sort_code = $2 WHERE id = $1`,
        [ids.otherOwnersRecords, TREATED],
      ),
    );

    const result = await updateTaxCategory('otherOwnersRecords', { taxExcluded: true });

    expect(result.errors).toBeUndefined();
    expect(await storedTaxExcluded('otherOwnersRecords')).toBe(true);
  });

  it('writes neither the entity fields nor the flag when the flag is refused', async () => {
    const result = await updateTaxCategory('treatedLocked', { name: 'Renamed', taxExcluded: true });

    // the refusal names the category as the request renames it; the rename is rolled back with it
    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions?.code).toBe('LEDGER_LOCK_CLASSIFICATION_ERROR');
    expect(result.errors?.[0]?.message).toContain('Tax category "Renamed"');
    expect(result.errors?.[0]?.message).toContain('tax-excluded flag cannot be changed');
    expect((await stored('treatedLocked')).name).toBe(
      `entity-classification-lock ${ids.treatedLocked}`,
    );
  });

  it('cannot be made to count afterwards: the flagged category cannot move under a treated sort code', async () => {
    expect((await updateTaxCategory('locked', { taxExcluded: true })).errors).toBeUndefined();

    const result = await updateTaxCategory('locked', { sortCode: TREATED });

    expectRefusal(result, { keys: ['locked'], what: 'sort code', reopenTo: '2024-06-29' });
  });

  it('is refused to an agent as to a person', async () => {
    const result = await updateTaxCategory('treatedLocked', { taxExcluded: true }, AGENT_HEADERS);

    expectRefusal(result, {
      keys: ['treatedLocked'],
      what: 'tax-excluded flag',
      reopenTo: '2024-06-29',
    });
  });
});

describe("a change of an entity's own IRS code", () => {
  // every sort code of the suite has the default IRS code 1000

  it('passes and is logged when the ledger is not locked', async () => {
    await setLedgerLock(null);

    const result = await updateTaxCategory('locked', { irsCode: 2300 });

    expect(result.errors).toBeUndefined();
    expect((await stored('locked')).irs_code).toBe(2300);
    expect(await auditEntries()).toEqual([
      {
        user_id: USER_ID,
        entity: 'FinancialEntity',
        entity_id: ids.locked,
        details: {
          name: `entity-classification-lock ${ids.locked}`,
          type: 'tax_category',
          irsCode: { from: null, to: 2300 },
        },
      },
    ]);
  });

  it('passes when the records of the entity are all after the lock date, or it has none', async () => {
    expect((await updateTaxCategory('open', { irsCode: 2300 })).errors).toBeUndefined();
    expect((await updateTaxCategory('unused', { irsCode: 2300 })).errors).toBeUndefined();

    expect((await stored('open')).irs_code).toBe(2300);
    expect((await stored('unused')).irs_code).toBe(2300);
  });

  it('is refused when a record of the entity is before the lock date, and writes nothing', async () => {
    const result = await updateTaxCategory('locked', { name: 'Renamed', irsCode: 2300 });

    expectRefusal(result, { keys: ['locked'], what: 'IRS code', reopenTo: '2024-06-29' });
    expect(await stored('locked')).toEqual({
      name: `entity-classification-lock ${ids.locked}`,
      sort_code: FROM,
      irs_code: null,
    });
    expect(await auditEntries()).toEqual([]);
  });

  it('counts a record on the lock date, and one by its value date', async () => {
    expectRefusal(await updateTaxCategory('onLockDate', { irsCode: 2300 }), {
      keys: ['onLockDate'],
      what: 'IRS code',
      reopenTo: '2024-12-30',
    });
    expectRefusal(await updateTaxCategory('valueDateOnly', { irsCode: 2300 }), {
      keys: ['valueDateOnly'],
      what: 'IRS code',
      reopenTo: '2024-12-29',
    });
  });

  it('is refused when changing a code of its own, and when clearing it', async () => {
    await setLedgerLock(null);
    await updateTaxCategory('locked', { irsCode: 2300 });
    await setLedgerLock(LOCK_DATE);

    expectRefusal(await updateTaxCategory('locked', { irsCode: 2400 }), {
      keys: ['locked'],
      what: 'IRS code',
      reopenTo: '2024-06-29',
    });
    // cleared, the entity would follow the default of its sort code, 1000
    expectRefusal(await updateTaxCategory('locked', { irsCode: null }), {
      keys: ['locked'],
      what: 'IRS code',
      reopenTo: '2024-06-29',
    });
    expect((await stored('locked')).irs_code).toBe(2300);
  });

  it("is not blocked by another owner's locked records", async () => {
    const result = await updateTaxCategory('otherOwnersRecords', { irsCode: 2300 });

    expect(result.errors).toBeUndefined();
    expect((await stored('otherOwnersRecords')).irs_code).toBe(2300);
  });

  it('passes and is not logged when the update sends the code it already has, or clears none', async () => {
    expect((await updateTaxCategory('locked', { irsCode: null })).errors).toBeUndefined();

    await setLedgerLock(null);
    await updateTaxCategory('locked', { irsCode: 2300 });
    await setLedgerLock(LOCK_DATE);
    await withSuperuserClient(client =>
      client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [OWNER_ID]),
    );

    const result = await updateTaxCategory('locked', { name: 'Renamed', irsCode: 2300 });

    expect(result.errors).toBeUndefined();
    expect(await stored('locked')).toEqual({ name: 'Renamed', sort_code: FROM, irs_code: 2300 });
    expect(await auditEntries()).toEqual([]);
  });

  it('passes, stores nothing and is not logged when the entity gets the code it already inherits', async () => {
    const result = await updateTaxCategory('locked', { irsCode: 1000 });

    expect(result.errors).toBeUndefined();
    expect((await stored('locked')).irs_code).toBeNull();
    expect(await auditEntries()).toEqual([]);
  });

  it('keeps a copy of the default that is already stored until it is cleared, which changes no report', async () => {
    await storeIrsCode('locked', 1000);

    const resent = await updateTaxCategory('locked', { name: 'Renamed', irsCode: 1000 });
    expect(resent.errors).toBeUndefined();
    expect((await stored('locked')).irs_code).toBe(1000);

    expect((await updateTaxCategory('locked', { irsCode: null })).errors).toBeUndefined();
    expect((await stored('locked')).irs_code).toBeNull();
  });

  it('names the day before the first record, and goes through at exactly that date', async () => {
    const refused = await updateTaxCategory('severalYears', { irsCode: 2300 });
    expectRefusal(refused, { keys: ['severalYears'], what: 'IRS code', reopenTo: '2021-12-31' });

    expect((await unlockLedger('2022-01-01')).errors).toBeUndefined();
    const stillRefused = await updateTaxCategory('severalYears', { irsCode: 2300 });
    expect(stillRefused.errors?.[0]?.extensions?.reopenTo).toBe('2021-12-31');

    expect((await unlockLedger('2021-12-31')).errors).toBeUndefined();
    const result = await updateTaxCategory('severalYears', { irsCode: 2300 });

    expect(result.errors).toBeUndefined();
    expect((await stored('severalYears')).irs_code).toBe(2300);
  });

  it('names both when the update also moves the entity to another sort code', async () => {
    const result = await updateTaxCategory('locked', { sortCode: TO, irsCode: 2300 });

    expectRefusal(result, {
      keys: ['locked'],
      what: 'sort code and IRS code',
      reopenTo: '2024-06-29',
    });
  });

  it('is refused through updateBusiness, and passes there for a business outside the locked period', async () => {
    expectRefusal(await updateBusiness('businessLocked', { irsCode: 2300 }), {
      keys: ['businessLocked'],
      what: 'IRS code',
      reopenTo: '2024-06-29',
    });

    const result = await updateBusiness('businessOpen', { irsCode: 2300 });

    expect(result.errors).toBeUndefined();
    expect((await stored('businessOpen')).irs_code).toBe(2300);
  });

  it('refuses the whole batch, naming every business in the way, and writes none of it', async () => {
    const result = await batchUpdateBusinesses(
      ['businessOpen', 'businessLocked', 'businessUnused', 'businessLockedEarlier'],
      { irsCode: 2300 },
    );

    expectRefusal(result, {
      keys: ['businessLocked', 'businessLockedEarlier'],
      what: 'IRS code',
      reopenTo: '2023-03-02',
    });
    expect((await stored('businessOpen')).irs_code).toBeNull();
    expect(await auditEntries()).toEqual([]);
  });

  it('lets a batch through that gives businesses the code they already inherit', async () => {
    const result = await batchUpdateBusinesses(['businessLocked', 'businessLockedEarlier'], {
      irsCode: 1000,
    });

    expect(result.errors).toBeUndefined();
    expect((await stored('businessLocked')).irs_code).toBeNull();
    expect(await auditEntries()).toEqual([]);
  });

  it('is refused to an agent as to a person', async () => {
    const result = await updateTaxCategory('locked', { irsCode: 2300 }, AGENT_HEADERS);

    expectRefusal(result, { keys: ['locked'], what: 'IRS code', reopenTo: '2024-06-29' });
  });
});

describe('a change from a tax year on', () => {
  it('moves an entity with locked records when the change starts after them, and keeps the earlier years', async () => {
    const result = await updateTaxCategory('locked', { sortCode: TO, classificationFromYear: 2025 });

    expect(result.errors).toBeUndefined();
    expect((await stored('locked')).sort_code).toBe(TO);
    expect(await pastValues('locked')).toEqual([
      { field: 'SORT_CODE', until_year: 2024, int_value: FROM, bool_value: null },
    ]);
    expect((await auditEntries()).map(entry => entry.details)).toEqual([
      expect.objectContaining({ sortCode: { from: FROM, to: TO }, fromYear: 2025 }),
    ]);
  });

  it('tells a refused change of every year the first tax year it could start from', async () => {
    const result = await updateTaxCategory('locked', { sortCode: TO });

    expectRefusal(result, { keys: ['locked'], what: 'sort code', reopenTo: '2024-06-29' });
    expect(result.errors![0].extensions?.earliestFromYear).toBe(2025);
    expect(result.errors![0].message).toContain('from the tax year 2025 on');
  });

  it('is refused when it starts in a year that has a locked record', async () => {
    const result = await updateTaxCategory('locked', { sortCode: TO, classificationFromYear: 2024 });

    expectRefusal(result, { keys: ['locked'], what: 'sort code', reopenTo: '2024-06-29' });
    expect((await stored('locked')).sort_code).toBe(FROM);
    expect(await pastValues('locked')).toEqual([]);
  });

  it('counts only the locked records of the years it reaches', async () => {
    // records in 2022, 2023 and 2024: from 2024 only the last is in the way
    const result = await updateTaxCategory('severalYears', {
      sortCode: TO,
      classificationFromYear: 2024,
    });

    expectRefusal(result, { keys: ['severalYears'], what: 'sort code', reopenTo: '2024-06-29' });
    expect(result.errors![0].extensions?.earliestFromYear).toBe(2025);
  });

  it('counts a record locked by its value date in the year of its invoice date', async () => {
    // invoiced 2025-01-05, value date 2024-12-30: locked, and reported in 2025
    const refused = await updateTaxCategory('valueDateOnly', {
      sortCode: TO,
      classificationFromYear: 2025,
    });
    expectRefusal(refused, { keys: ['valueDateOnly'], what: 'sort code', reopenTo: '2024-12-29' });
    expect(refused.errors![0].extensions?.earliestFromYear).toBe(2026);

    const result = await updateTaxCategory('valueDateOnly', {
      sortCode: TO,
      classificationFromYear: 2026,
    });
    expect(result.errors).toBeUndefined();
    expect(await pastValues('valueDateOnly')).toEqual([
      { field: 'SORT_CODE', until_year: 2025, int_value: FROM, bool_value: null },
    ]);
  });

  it('is undone by setting the earlier value back from the same year', async () => {
    await updateTaxCategory('locked', { sortCode: TO, classificationFromYear: 2025 });
    const result = await updateTaxCategory('locked', { sortCode: FROM, classificationFromYear: 2025 });

    expect(result.errors).toBeUndefined();
    expect((await stored('locked')).sort_code).toBe(FROM);
    expect(await pastValues('locked')).toEqual([]);
  });

  it('keeps the earlier years when a later save sends the current value again', async () => {
    await updateTaxCategory('locked', { sortCode: TO, classificationFromYear: 2025 });
    const result = await updateTaxCategory('locked', { sortCode: TO, name: 'renamed' });

    expect(result.errors).toBeUndefined();
    expect((await stored('locked')).name).toBe('renamed');
    expect(await pastValues('locked')).toHaveLength(1);
  });

  it('refuses a later change of every year that would rewrite the locked years it kept', async () => {
    await updateTaxCategory('locked', { sortCode: TO, classificationFromYear: 2025 });
    const result = await updateTaxCategory('locked', { sortCode: TREATED });

    expectRefusal(result, { keys: ['locked'], what: 'sort code', reopenTo: '2024-06-29' });
    expect((await stored('locked')).sort_code).toBe(TO);
    expect(await pastValues('locked')).toHaveLength(1);
  });

  it('lets a second change start later, and a change of every year replace them all', async () => {
    await updateTaxCategory('open', { sortCode: TO, classificationFromYear: 2026 });
    await updateTaxCategory('open', { sortCode: TREATED, classificationFromYear: 2028 });
    expect(await pastValues('open')).toEqual([
      { field: 'SORT_CODE', until_year: 2025, int_value: FROM, bool_value: null },
      { field: 'SORT_CODE', until_year: 2027, int_value: TO, bool_value: null },
    ]);

    await setLedgerLock(null);
    const result = await updateTaxCategory('open', { sortCode: FROM });
    expect(result.errors).toBeUndefined();
    expect((await stored('open')).sort_code).toBe(FROM);
    expect(await pastValues('open')).toEqual([]);
  });

  it("dates a change of the entity's own IRS code and of the tax-excluded flag the same way", async () => {
    const irsCode = await updateTaxCategory('locked', { irsCode: 2300, classificationFromYear: 2025 });
    expect(irsCode.errors).toBeUndefined();
    expect((await stored('locked')).irs_code).toBe(2300);
    expect(await pastValues('locked')).toEqual([
      { field: 'IRS_CODE', until_year: 2024, int_value: null, bool_value: null },
    ]);

    const refused = await updateTaxCategory('treatedLocked', { taxExcluded: true });
    expect(refused.errors![0].extensions?.earliestFromYear).toBe(2025);
    const flag = await updateTaxCategory('treatedLocked', {
      taxExcluded: true,
      classificationFromYear: 2025,
    });
    expect(flag.errors).toBeUndefined();
    expect(await storedTaxExcluded('treatedLocked')).toBe(true);
    expect(await pastValues('treatedLocked')).toEqual([
      { field: 'TAX_EXCLUDED', until_year: 2024, int_value: null, bool_value: false },
    ]);
  });

  it('moves a batch of businesses, each keeping its earlier years', async () => {
    const result = await batchUpdateBusinesses(['businessLocked', 'businessLockedEarlier'], {
      sortCode: TO,
      classificationFromYear: 2025,
    });

    expect(result.errors).toBeUndefined();
    expect((await stored('businessLocked')).sort_code).toBe(TO);
    expect(await pastValues('businessLockedEarlier')).toEqual([
      { field: 'SORT_CODE', until_year: 2024, int_value: FROM, bool_value: null },
    ]);
  });

  it('refuses a year that is not a tax year', async () => {
    const result = await updateTaxCategory('open', { sortCode: TO, classificationFromYear: 25 });

    expect(result.errors?.[0]?.message ?? JSON.stringify(result.data)).toContain(
      'classificationFromYear must be a tax year',
    );
    expect((await stored('open')).sort_code).toBe(FROM);
  });

  it('is open to an agent', async () => {
    const result = await updateTaxCategory(
      'locked',
      { sortCode: TO, classificationFromYear: 2025 },
      AGENT_HEADERS,
    );

    expect(result.errors).toBeUndefined();
    expect((await stored('locked')).sort_code).toBe(TO);
  });
});

describe('the ledger lock moving while a change is checked', () => {
  it('waits for the change: the lock date is read under the row lock moveLedgerLock takes', async () => {
    // Hold the admin-context row as moveLedgerLock does, with the ledger still open.
    await setLedgerLock(null);
    const holder = await db.getPool().connect();
    try {
      await holder.query('BEGIN');
      await holder.query(
        `SELECT ledger_lock FROM ${qualifyTable('businesses_admin')} WHERE id = $1 FOR UPDATE`,
        [OWNER_ID],
      );

      let settled = false;
      const pending = updateTaxCategory('locked', { sortCode: TO }).finally(() => {
        settled = true;
      });
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(settled).toBe(false);

      // The lock lands first; the change, which started while the ledger was open, must see it.
      await holder.query(
        `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`,
        [LOCK_DATE, OWNER_ID],
      );
      await holder.query('COMMIT');

      expectRefusal(await pending, { keys: ['locked'], what: 'sort code', reopenTo: '2024-06-29' });
      expect((await stored('locked')).sort_code).toBe(FROM);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
    }
  });
});

describe('an AI agent', () => {
  it('may classify an entity the locked period does not use', async () => {
    const result = await updateTaxCategory('open', { sortCode: TO }, AGENT_HEADERS);

    expect(result.errors).toBeUndefined();
    expect((await stored('open')).sort_code).toBe(TO);
  });

  it('gets the same refusal as a person, and cannot reopen the ledger to get past it', async () => {
    const result = await updateTaxCategory('locked', { sortCode: TO }, AGENT_HEADERS);

    expectRefusal(result, { keys: ['locked'], what: 'sort code', reopenTo: '2024-06-29' });
    expect((await stored('locked')).sort_code).toBe(FROM);

    const reopen = await unlockLedger('2024-06-29', AGENT_HEADERS);
    expect(reopen.errors?.[0]?.extensions?.code).toBe('AGENT_FORBIDDEN');
  });
});
