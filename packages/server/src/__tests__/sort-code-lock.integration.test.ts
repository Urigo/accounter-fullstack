import { randomUUID } from 'node:crypto';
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
 * `updateSortCode` and the ledger lock, through the real application and a real database.
 *
 * The reports of every year are computed from a sort code's current tax treatment and default IRS
 * code. A change to either is refused when ledger records on or before the owner's ledger lock
 * date use the sort code, and is written to the audit log when it goes through. All data here is
 * made up.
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
                throw new Error(`${String(key)} is stubbed in the sort code lock test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'sort-code-lock-owner');
const OTHER_OWNER_ID = makeUUID('business', 'sort-code-lock-other-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owner's */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'sort-code-lock-user');
const OWNERS = [OWNER_ID, OTHER_OWNER_ID];

const LOCK_DATE = '2024-12-31';

/** Sort codes of the owner, each with one tax category under it. */
const OPEN = 9101; // a record after the lock date only
const LOCKED = 9102; // a record before the lock date
const ON_LOCK_DATE = 9103; // a record exactly on the lock date
const OTHER_OWNERS_RECORDS = 9104; // locked records, but only of another owner
const OWN_IRS_CODE = 9105; // a locked record on an entity with an IRS code of its own
const INHERITED_IRS_CODE = 9106; // a locked record on an entity that takes the default IRS code
const VALUE_DATE_ONLY = 9107; // a record invoiced after the lock date, with a value date before it
const SEVERAL_YEARS = 9108; // records in 2022, 2023 and 2024; the first on the first day of the books
const SORT_CODES = [
  OPEN,
  LOCKED,
  ON_LOCK_DATE,
  OTHER_OWNERS_RECORDS,
  OWN_IRS_CODE,
  INHERITED_IRS_CODE,
  VALUE_DATE_ONLY,
  SEVERAL_YEARS,
];

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function updateSortCode(
  key: number,
  fields: Record<string, unknown>,
): Promise<GraphQLResponse> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: /* GraphQL */ `
        mutation ($key: Int!, $fields: UpdateSortCodeFieldsInput!) {
          updateSortCode(key: $key, fields: $fields)
        }
      `,
      variables: { key, fields },
    }),
  });
  return (await response.json()) as GraphQLResponse;
}

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

type StoredSortCode = { name: string; tax_treatment: string | null; default_irs_code: number | null };

async function storedSortCode(key: number, ownerId = OWNER_ID): Promise<StoredSortCode> {
  const { rows } = await withSuperuserClient(client =>
    client.query<StoredSortCode>(
      `SELECT name, tax_treatment, default_irs_code FROM ${qualifyTable('sort_codes')}
       WHERE key = $1 AND owner_id = $2`,
      [key, ownerId],
    ),
  );
  return rows[0];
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
       WHERE business_id = $1 AND action = 'SORT_CODE_CLASSIFICATION_CHANGED'
       ORDER BY created_at`,
      [OWNER_ID],
    ),
  );
  return rows;
}

const setLedgerLock = (date: string | null, ownerId = OWNER_ID) =>
  withSuperuserClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`, [
      date,
      ownerId,
    ]),
  );

/** Back to the seeded state: no treatment, default IRS code 1000, the lock on, an empty log. */
async function resetSortCodes() {
  await withSuperuserClient(async client => {
    await client.query(
      `UPDATE ${qualifyTable('sort_codes')}
       SET name = 'sort code ' || key, tax_treatment = NULL, default_irs_code = 1000
       WHERE owner_id = ANY($1)`,
      [OWNERS],
    );
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('sort_code_classification_history')} WHERE owner_id = ANY($1)`,
      [OWNERS],
    );
    // an entity a test moved from a tax year on goes back to the sort code it kept for the past
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} fe SET sort_code = h.int_value
       FROM ${qualifyTable('financial_entity_classification_history')} h
       WHERE h.financial_entity_id = fe.id AND h.field = 'SORT_CODE' AND h.owner_id = ANY($1)`,
      [OWNERS],
    );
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

/** A tax category of `ownerId` under its sort code `sortCode`. Returns its id. */
async function seedEntity(
  client: PoolClient,
  ownerId: string,
  sortCode: number,
  irsCode: number | null = null,
): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code, irs_code)
     VALUES ($1, $2, 'tax_category', $3, $4, $5)`,
    [id, `sort-code-lock entity ${sortCode}`, ownerId, sortCode, irsCode],
  );
  await client.query(`INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`, [
    id,
    ownerId,
  ]);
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
     VALUES ($1, $2, 'ILS', $3, $4, 'sort-code-lock', $5)`,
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
    await seedOwner(client, OWNER_ID, 'Sort code lock owner');
    await seedOwner(client, OTHER_OWNER_ID, 'Sort code lock other owner');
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
    const entity = (key: number, irsCode: number | null = null) =>
      seedEntity(client, OWNER_ID, key, irsCode);

    await seedRecord(client, OWNER_ID, charge, await entity(OPEN), '2025-01-01');
    await seedRecord(client, OWNER_ID, charge, await entity(LOCKED), '2024-06-30');
    await seedRecord(client, OWNER_ID, charge, await entity(ON_LOCK_DATE), LOCK_DATE);
    await seedRecord(client, OWNER_ID, charge, await entity(OWN_IRS_CODE, 2000), '2024-06-30');
    await seedRecord(client, OWNER_ID, charge, await entity(INHERITED_IRS_CODE), '2024-06-30');
    await seedRecord(
      client,
      OWNER_ID,
      charge,
      await entity(VALUE_DATE_ONLY),
      '2025-01-05',
      '2024-12-30',
    );

    const severalYears = await entity(SEVERAL_YEARS);
    for (const date of ['2022-01-01', '2023-05-10', '2024-06-30']) {
      await seedRecord(client, OWNER_ID, charge, severalYears, date);
    }
    // an entity with its own IRS code, used earlier still: outside a default-IRS-code check
    await seedRecord(client, OWNER_ID, charge, await entity(SEVERAL_YEARS, 2000), '2021-03-03');

    // Another owner: the same key in its own chart with a locked record, and a locked record of
    // its own that posts to this owner's entity. Neither is part of this owner's reports.
    const otherCharge = await seedCharge(client, OTHER_OWNER_ID);
    await seedRecord(
      client,
      OTHER_OWNER_ID,
      otherCharge,
      await seedEntity(client, OTHER_OWNER_ID, OTHER_OWNERS_RECORDS),
      '2024-06-30',
    );
    await seedRecord(
      client,
      OTHER_OWNER_ID,
      otherCharge,
      await entity(OTHER_OWNERS_RECORDS),
      '2024-06-30',
    );
  });
  await setLedgerLock(LOCK_DATE, OTHER_OWNER_ID);

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(resetSortCodes);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwners();
  await db.close();
});

/** `reopenTo`: the day before the earliest record the check counted. */
function expectRefusal(result: GraphQLResponse, key: number, reopenTo?: string) {
  expect(result.errors).toHaveLength(1);
  const [error] = result.errors!;
  expect(error.extensions?.code).toBe('LEDGER_LOCK_CLASSIFICATION_ERROR');
  expect(error.extensions?.sortCode).toBe(key);
  expect(error.extensions?.ledgerLock).toBe(LOCK_DATE);
  // names the sort code, the lock date and the way forward
  expect(error.message).toContain(`Sort code ${key}`);
  expect(error.message).toContain(LOCK_DATE);
  expect(error.message).toContain('unlockLedger');
  expect(error.message).toContain('step 8');
  expect(error.extensions?.reopenTo).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
  expect(error.message).toContain(`${error.extensions?.reopenTo} as the new lock date`);
  if (reopenTo) {
    expect(error.extensions?.reopenTo).toBe(reopenTo);
  }
}

/** Reopens the ledger through the API, as step 8 of the annual audit screen does. */
async function unlockLedger(date: string): Promise<GraphQLResponse> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: /* GraphQL */ `
        mutation ($date: TimelessDate!) {
          unlockLedger(date: $date, reason: "reclassify a sort code")
        }
      `,
      variables: { date },
    }),
  });
  return (await response.json()) as GraphQLResponse;
}

describe('a change of tax treatment', () => {
  it('passes and is logged when the ledger is not locked', async () => {
    await setLedgerLock(null);

    const result = await updateSortCode(LOCKED, { taxTreatment: 'RESERVES' });

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ updateSortCode: true });
    expect((await storedSortCode(LOCKED)).tax_treatment).toBe('RESERVES');
    expect(await auditEntries()).toEqual([
      {
        user_id: USER_ID,
        entity: 'SortCode',
        entity_id: `${OWNER_ID}|${LOCKED}`,
        details: { sortCode: LOCKED, taxTreatment: { from: null, to: 'RESERVES' } },
      },
    ]);
  });

  it('passes when the sort code has records only after the lock date', async () => {
    const result = await updateSortCode(OPEN, { taxTreatment: 'BUSINESS_TRIPS' });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(OPEN)).tax_treatment).toBe('BUSINESS_TRIPS');
    expect(await auditEntries()).toHaveLength(1);
  });

  it('is refused when the sort code has a record before the lock date, and writes nothing', async () => {
    const result = await updateSortCode(LOCKED, { name: 'Renamed', taxTreatment: 'RESERVES' });

    expectRefusal(result, LOCKED, '2024-06-29');
    expect(await storedSortCode(LOCKED)).toEqual({
      name: `sort code ${LOCKED}`,
      tax_treatment: null,
      default_irs_code: 1000,
    });
    expect(await auditEntries()).toEqual([]);
  });

  it('is refused when clearing it, too', async () => {
    await setLedgerLock(null);
    await updateSortCode(LOCKED, { taxTreatment: 'RESERVES' });
    await setLedgerLock(LOCK_DATE);

    const result = await updateSortCode(LOCKED, { taxTreatment: null });

    expectRefusal(result, LOCKED);
    expect((await storedSortCode(LOCKED)).tax_treatment).toBe('RESERVES');
  });

  it('counts a record dated exactly on the lock date as locked', async () => {
    const result = await updateSortCode(ON_LOCK_DATE, { taxTreatment: 'RESERVES' });

    expectRefusal(result, ON_LOCK_DATE, '2024-12-30');
    expect((await storedSortCode(ON_LOCK_DATE)).tax_treatment).toBeNull();
  });

  it('counts a record by its value date as the ledger lock does', async () => {
    const result = await updateSortCode(VALUE_DATE_ONLY, { taxTreatment: 'RESERVES' });

    expectRefusal(result, VALUE_DATE_ONLY, '2024-12-29');
  });

  it("is not blocked by another owner's locked records", async () => {
    const result = await updateSortCode(OTHER_OWNERS_RECORDS, { taxTreatment: 'RESERVES' });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(OTHER_OWNERS_RECORDS)).tax_treatment).toBe('RESERVES');
    // and the other owner's sort code of the same key is not touched
    expect((await storedSortCode(OTHER_OWNERS_RECORDS, OTHER_OWNER_ID)).tax_treatment).toBeNull();
  });

  it('goes through again once the ledger is reopened to before the records', async () => {
    await setLedgerLock('2023-12-31');

    const result = await updateSortCode(LOCKED, { taxTreatment: 'RESERVES' });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(LOCKED)).tax_treatment).toBe('RESERVES');
  });
});

describe('a sort code used in several locked years', () => {
  it('names the day before its first record as the date to reopen to', async () => {
    const result = await updateSortCode(SEVERAL_YEARS, { taxTreatment: 'RESERVES' });

    // the earliest record of all its entities
    expectRefusal(result, SEVERAL_YEARS, '2021-03-02');
  });

  it('counts only inheriting entities for a default IRS code change', async () => {
    const result = await updateSortCode(SEVERAL_YEARS, { defaultIrsCode: 1300 });

    // 2022-01-01 is the first day of that entity's records: the day before is still a valid date
    expectRefusal(result, SEVERAL_YEARS, '2021-12-31');
  });

  it('is still refused after reopening only the last year, with the same date', async () => {
    expect((await unlockLedger('2023-12-31')).errors).toBeUndefined();

    const result = await updateSortCode(SEVERAL_YEARS, { defaultIrsCode: 1300 });

    expect(result.errors?.[0]?.extensions?.ledgerLock).toBe('2023-12-31');
    expect(result.errors?.[0]?.extensions?.reopenTo).toBe('2021-12-31');
    expect((await storedSortCode(SEVERAL_YEARS)).default_irs_code).toBe(1000);
  });

  it('is refused one day short of the stated date, and goes through at exactly that date', async () => {
    expect((await unlockLedger('2022-01-01')).errors).toBeUndefined();
    const refused = await updateSortCode(SEVERAL_YEARS, { defaultIrsCode: 1300 });
    expect(refused.errors?.[0]?.extensions?.reopenTo).toBe('2021-12-31');

    // unlockLedger takes the stated date as it is
    expect((await unlockLedger('2021-12-31')).errors).toBeUndefined();
    const result = await updateSortCode(SEVERAL_YEARS, { defaultIrsCode: 1300 });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(SEVERAL_YEARS)).default_irs_code).toBe(1300);
  });

  it('needs the earlier date for a tax treatment change, and goes through there', async () => {
    expect((await unlockLedger('2021-12-31')).errors).toBeUndefined();
    const refused = await updateSortCode(SEVERAL_YEARS, { taxTreatment: 'RESERVES' });
    expect(refused.errors?.[0]?.extensions?.reopenTo).toBe('2021-03-02');

    expect((await unlockLedger('2021-03-02')).errors).toBeUndefined();
    const result = await updateSortCode(SEVERAL_YEARS, { taxTreatment: 'RESERVES' });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(SEVERAL_YEARS)).tax_treatment).toBe('RESERVES');
  });
});

describe('an update that changes no classification, on a sort code a locked period uses', () => {
  it('passes for a name alone, and is not logged', async () => {
    const result = await updateSortCode(LOCKED, { name: 'Renamed' });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(LOCKED)).name).toBe('Renamed');
    expect(await auditEntries()).toEqual([]);
  });

  it('passes when it sends the stored treatment and default IRS code', async () => {
    const result = await updateSortCode(LOCKED, {
      name: 'Renamed',
      taxTreatment: null,
      defaultIrsCode: 1000,
    });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(LOCKED)).name).toBe('Renamed');
    expect(await auditEntries()).toEqual([]);
  });
});

describe('a change of default IRS code', () => {
  it('is refused when a locked record posts to an entity that inherits it', async () => {
    const result = await updateSortCode(INHERITED_IRS_CODE, { defaultIrsCode: 1300 });

    expectRefusal(result, INHERITED_IRS_CODE);
    expect(result.errors?.[0]?.message).toContain('default IRS code');
    expect((await storedSortCode(INHERITED_IRS_CODE)).default_irs_code).toBe(1000);
    expect(await auditEntries()).toEqual([]);
  });

  it('passes and is logged when the locked records are on entities with their own IRS code', async () => {
    const result = await updateSortCode(OWN_IRS_CODE, { defaultIrsCode: 1300 });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(OWN_IRS_CODE)).default_irs_code).toBe(1300);
    expect((await auditEntries()).map(entry => entry.details)).toEqual([
      { sortCode: OWN_IRS_CODE, defaultIrsCode: { from: 1000, to: 1300 } },
    ]);
  });

  it('does not excuse a change of tax treatment sent with it', async () => {
    const result = await updateSortCode(OWN_IRS_CODE, {
      defaultIrsCode: 1300,
      taxTreatment: 'RESERVES',
    });

    expectRefusal(result, OWN_IRS_CODE);
    expect((await storedSortCode(OWN_IRS_CODE)).default_irs_code).toBe(1000);
  });
});

describe('a change from a tax year on', () => {
  const pastValues = () =>
    withSuperuserClient(client =>
      client
        .query(
          `SELECT sort_code_key, field, until_year, tax_treatment::text, int_value
           FROM ${qualifyTable('sort_code_classification_history')}
           WHERE owner_id = $1 ORDER BY sort_code_key, field, until_year`,
          [OWNER_ID],
        )
        .then(result => result.rows),
    );

  it('tells a refused change of every year the first tax year it could start from', async () => {
    const result = await updateSortCode(LOCKED, { taxTreatment: 'RESERVES' });

    expectRefusal(result, LOCKED);
    expect(result.errors![0].extensions?.earliestFromYear).toBe(2025);
    expect(result.errors![0].message).toContain('from the tax year 2025 on');
  });

  it('goes through when it starts after the locked records, and keeps the earlier years', async () => {
    const result = await updateSortCode(LOCKED, {
      taxTreatment: 'RESERVES',
      defaultIrsCode: 1300,
      classificationFromYear: 2025,
    });

    expect(result.errors).toBeUndefined();
    expect(await storedSortCode(LOCKED)).toMatchObject({
      tax_treatment: 'RESERVES',
      default_irs_code: 1300,
    });
    expect(await pastValues()).toEqual([
      {
        sort_code_key: LOCKED,
        field: 'DEFAULT_IRS_CODE',
        until_year: 2024,
        tax_treatment: null,
        int_value: 1000,
      },
      {
        sort_code_key: LOCKED,
        field: 'TAX_TREATMENT',
        until_year: 2024,
        tax_treatment: null,
        int_value: null,
      },
    ]);
  });

  it('sets R&D depreciation from the year after a locked one without rewriting the locked year', async () => {
    // the filed, locked year keeps "no treatment": its depreciation stays in R&D for tax
    const everyYear = await updateSortCode(LOCKED, { taxTreatment: 'RND_DEPRECIATION' });
    expectRefusal(everyYear, LOCKED);
    expect((await storedSortCode(LOCKED)).tax_treatment).toBeNull();

    const result = await updateSortCode(LOCKED, {
      taxTreatment: 'RND_DEPRECIATION',
      classificationFromYear: 2025,
    });

    expect(result.errors).toBeUndefined();
    expect((await storedSortCode(LOCKED)).tax_treatment).toBe('RND_DEPRECIATION');
    expect(await pastValues()).toEqual([
      {
        sort_code_key: LOCKED,
        field: 'TAX_TREATMENT',
        until_year: 2024,
        tax_treatment: null,
        int_value: null,
      },
    ]);
  });

  it('is refused when it starts in a year that has a locked record', async () => {
    const result = await updateSortCode(LOCKED, {
      taxTreatment: 'RESERVES',
      classificationFromYear: 2024,
    });

    expectRefusal(result, LOCKED, '2024-06-29');
    expect(await pastValues()).toEqual([]);
  });

  it('counts the locked records of an entity in the years it was under the sort code', async () => {
    // The entity of LOCKED (a record on 2024-06-30) moves to OPEN from 2025 on.
    await withSuperuserClient(async client => {
      const { rows } = await client.query<{ id: string }>(
        `UPDATE ${qualifyTable('financial_entities')} SET sort_code = $1
         WHERE owner_id = $2 AND sort_code = $3 RETURNING id`,
        [OPEN, OWNER_ID, LOCKED],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entity_classification_history')}
           (owner_id, financial_entity_id, field, until_year, int_value)
         VALUES ($1, $2, 'SORT_CODE', 2024, $3)`,
        [OWNER_ID, rows[0].id, LOCKED],
      );
    });

    // LOCKED has no entity now, but the 2024 reports read that record under it
    expectRefusal(await updateSortCode(LOCKED, { taxTreatment: 'RESERVES' }), LOCKED, '2024-06-29');
    // from 2025 on nothing locked is under it
    const fromNextYear = await updateSortCode(LOCKED, {
      taxTreatment: 'RESERVES',
      classificationFromYear: 2025,
    });
    expect(fromNextYear.errors).toBeUndefined();

    // OPEN has the entity now, but not in 2024, the year of its locked record
    const open = await updateSortCode(OPEN, { taxTreatment: 'RESERVES' });
    expect(open.errors).toBeUndefined();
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
      const pending = updateSortCode(LOCKED, { taxTreatment: 'RESERVES' }).finally(() => {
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

      expectRefusal(await pending, LOCKED);
      expect((await storedSortCode(LOCKED)).tax_treatment).toBeNull();
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
    }
  });
});
