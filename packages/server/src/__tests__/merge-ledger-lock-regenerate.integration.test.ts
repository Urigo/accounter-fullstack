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
import { CountryCode, Currency } from '../shared/enums.js';
import {
  createBusiness,
  createCharge,
  createDocument,
  createFinancialAccount,
  createTaxCategory,
  createTransaction,
} from './factories/index.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { insertFixture } from './helpers/fixture-loader.js';
import type { Fixture } from './helpers/fixture-types.js';
import { qualifyTable } from './helpers/test-db-config.js';
import { queryPastLedgerLockTrigger } from './helpers/locked-ledger-records.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';


/**
 * A merge of charges followed by a regeneration, with the ledger locked in between, through the
 * real application and a real database (#5742, #5965).
 *
 * The base charge is of the closed year and its records are locked. The merged charge is of the
 * open year. After the merge the base charge holds both, and regenerating it must leave the locked
 * records as they are. All data here is made up.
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
                throw new Error(`${String(key)} is stubbed in the merge and regenerate test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);
vi.mock('@accounter/shaam6111-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'merge-regenerate-owner');
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'merge-regenerate-user');
const SUPPLIER_ID = makeUUID('business', 'merge-regenerate-supplier');
const EXPENSE_TAX_CATEGORY_ID = makeUUID('tax-category', 'merge-regenerate-expense');
const BANK_TAX_CATEGORY_ID = makeUUID('tax-category', 'merge-regenerate-bank');
const ACCOUNT_NUMBER = 'MERGE-REGENERATE-BANK-001';

const LOCK_DATE = '2024-12-31';
const CLOSED_CHARGE_ID = makeUUID('charge', 'merge-regenerate-closed');
const OPEN_CHARGE_ID = makeUUID('charge', 'merge-regenerate-open');

function receiptCharge(chargeId: string, key: string, amount: number, date: string, debit: string) {
  return {
    charge: createCharge(
      { owner_id: OWNER_ID, tax_category_id: EXPENSE_TAX_CATEGORY_ID },
      { id: chargeId, user_description: `merge-regenerate ${key}` },
    ),
    transaction: createTransaction(
      {
        charge_id: chargeId,
        business_id: SUPPLIER_ID,
        amount: `-${amount}.00`,
        currency: Currency.Ils,
        event_date: date,
        is_fee: false,
        owner_id: OWNER_ID,
      },
      {
        id: makeUUID('transaction', `merge-regenerate-${key}`),
        account_id: ACCOUNT_NUMBER,
        debit_date: debit,
        current_balance: '0',
        owner_id: OWNER_ID,
      },
    ),
    document: createDocument(
      {
        charge_id: chargeId,
        creditor_id: SUPPLIER_ID,
        debtor_id: OWNER_ID,
        type: 'RECEIPT',
        total_amount: amount,
        currency_code: Currency.Ils,
        date,
        owner_id: OWNER_ID,
      },
      {
        id: makeUUID('document', `merge-regenerate-${key}`),
        serial_number: `MERGE-REGENERATE-${key}`,
        owner_id: OWNER_ID,
      },
    ),
  };
}

const closed = receiptCharge(CLOSED_CHARGE_ID, 'closed', 500, '2024-06-10', '2024-06-12');
const open = receiptCharge(OPEN_CHARGE_ID, 'open', 500, '2025-02-03', '2025-02-05');

const fixture: Fixture = {
  businesses: {
    businesses: [
      createBusiness({ id: OWNER_ID, name: 'Merge regenerate owner', country: CountryCode.Israel }),
      createBusiness({
        id: SUPPLIER_ID,
        name: 'Merge Regenerate Supplier',
        country: CountryCode.Israel,
        governmentId: '514000019',
        isReceiptEnough: true,
        ownerId: OWNER_ID,
      }),
    ],
  },
  taxCategories: {
    taxCategories: [
      createTaxCategory({ id: EXPENSE_TAX_CATEGORY_ID, name: 'Merge Regenerate Expenses', ownerId: OWNER_ID }),
      createTaxCategory({ id: BANK_TAX_CATEGORY_ID, name: 'Merge Regenerate Bank', ownerId: OWNER_ID }),
    ],
  },
  accounts: {
    accounts: [
      createFinancialAccount({ accountNumber: ACCOUNT_NUMBER, type: 'BANK_ACCOUNT', ownerId: OWNER_ID }),
    ],
  },
  accountTaxCategories: {
    mappings: [
      {
        accountNumber: ACCOUNT_NUMBER,
        currency: Currency.Ils,
        taxCategoryId: BANK_TAX_CATEGORY_ID,
        ownerId: OWNER_ID,
      },
    ],
  },
  charges: { charges: [closed.charge, open.charge] },
  transactions: { transactions: [closed.transaction, open.transaction] },
  documents: { documents: [closed.document, open.document] },
};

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

async function regenerate(chargeId: string) {
  const result = await execute(
    /* GraphQL */ `
      mutation ($chargeIds: [UUID!]!) {
        regenerateLedgerRecords(chargeIds: $chargeIds) {
          __typename
          ... on CommonError {
            message
          }
        }
      }
    `,
    { chargeIds: [chargeId] },
  );
  expect(result.errors).toBeUndefined();
  expect(result.data?.regenerateLedgerRecords).toEqual([{ __typename: 'Ledger' }]);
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

const lockLedger = (date: string, overrideReason?: string) =>
  execute(
    /* GraphQL */ `
      mutation ($date: TimelessDate!, $overrideReason: String) {
        lockLedgerRecords(date: $date, overrideReason: $overrideReason)
      }
    `,
    { date, overrideReason },
  );

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

type StoredRecord = Record<string, unknown> & { id: string; charge_id: string; locked: boolean };

/** Every stored record of the charges, whole rows, in a stable order. */
async function storedRecords(...chargeIds: string[]): Promise<StoredRecord[]> {
  const { rows } = await withSuperuserClient(client =>
    client.query<StoredRecord>(
      `SELECT *, invoice_date::text AS invoice_date, value_date::text AS value_date
       FROM ${qualifyTable('ledger_records')} WHERE charge_id = ANY($1) ORDER BY id`,
      [chargeIds],
    ),
  );
  return rows;
}

const isFrozen = (record: StoredRecord) =>
  record.locked ||
  (record.invoice_date as string) <= LOCK_DATE ||
  (record.value_date as string) <= LOCK_DATE;

async function removeFixture() {
  await withSuperuserClient(async client => {
    for (const table of ['ledger_records', 'documents', 'transactions', 'charges']) {
      const sql = `DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`;
      await (table === 'ledger_records'
        ? queryPastLedgerLockTrigger(client, sql, [OWNER_ID])
        : client.query(sql, [OWNER_ID]));
    }
    await client.query(
      `DELETE FROM ${qualifyTable('financial_accounts_tax_categories')} WHERE tax_category_id = $1`,
      [BANK_TAX_CATEGORY_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE account_number = $1`, [
      ACCOUNT_NUMBER,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE id = ANY($1)`, [
      [EXPENSE_TAX_CATEGORY_ID, BANK_TAX_CATEGORY_ID],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [SUPPLIER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      [SUPPLIER_ID, EXPENSE_TAX_CATEGORY_ID, BANK_TAX_CATEGORY_ID],
    ]);
    await client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = NULL WHERE id = $1`, [
      OWNER_ID,
    ]);
  });
}

async function removeOwner() {
  await withSuperuserClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [OWNER_ID]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeFixture();
  await removeOwner();

  await withSuperuserClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Merge regenerate owner', 'business', NULL)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
      [OWNER_ID],
    );
    await client.query(`UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`, [
      OWNER_ID,
    ]);
    await client.query(`INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`, [
      OWNER_ID,
    ]);
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );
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
  await removeFixture();
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await insertFixture(client, fixture, OWNER_ID);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeFixture();
  await removeOwner();
});

describe('merging an open charge into a charge with locked records, then regenerating', () => {
  it('keeps the locked records and the moved ones as they are', async () => {
    await regenerate(CLOSED_CHARGE_ID);
    await regenerate(OPEN_CHARGE_ID);
    const lock = await lockLedger(LOCK_DATE);
    expect(lock.errors).toBeUndefined();

    const before = await storedRecords(CLOSED_CHARGE_ID, OPEN_CHARGE_ID);
    const frozenBefore = before.filter(isFrozen);
    const openBefore = before.filter(record => !isFrozen(record));
    expect(frozenBefore.length).toBeGreaterThan(0);
    expect(openBefore.length).toBeGreaterThan(0);
    expect(frozenBefore.every(record => record.charge_id === CLOSED_CHARGE_ID)).toBe(true);
    expect(openBefore.every(record => record.charge_id === OPEN_CHARGE_ID)).toBe(true);

    const merge = await mergeCharges(CLOSED_CHARGE_ID, [OPEN_CHARGE_ID]);
    expect(merge.errors).toBeUndefined();

    const afterMerge = await storedRecords(CLOSED_CHARGE_ID, OPEN_CHARGE_ID);
    expect(afterMerge.filter(isFrozen)).toEqual(frozenBefore);
    // the open records moved to the base charge, and nothing else about them changed
    expect(afterMerge.filter(record => !isFrozen(record))).toEqual(
      openBefore.map(record => ({
        ...record,
        charge_id: CLOSED_CHARGE_ID,
        updated_at: expect.any(Date),
      })),
    );

    await regenerate(CLOSED_CHARGE_ID);

    const afterRegeneration = await storedRecords(CLOSED_CHARGE_ID);
    // the locked records: not changed, not deleted
    expect(afterRegeneration.filter(isFrozen)).toEqual(frozenBefore);
    // nothing was posted on their behalf: the merged charge generates what the two generated
    expect(afterRegeneration).toHaveLength(before.length);
  });

  async function remove(table: string, id: string | undefined) {
    await withSuperuserClient(client => {
      const sql = `DELETE FROM ${qualifyTable(table)} WHERE id = $1`;
      return table === 'ledger_records'
        ? queryPastLedgerLockTrigger(client, sql, [id])
        : client.query(sql, [id]);
    });
  }

  // A document of one year matched to its payment of the other: what a late match looks like.
  it.each([
    ['a locked document and an open payment', 'transactions', closed.transaction.id, 'documents', open.document.id],
    ['a locked payment and an open document', 'documents', closed.document.id, 'transactions', open.transaction.id],
  ])('posts nothing new for %s', async (_name, closedTable, closedId, openTable, openId) => {
    await remove(closedTable, closedId);
    await remove(openTable, openId);
    await regenerate(CLOSED_CHARGE_ID);
    await regenerate(OPEN_CHARGE_ID);
    // half a charge is not ready for the lock, so the year was closed over it with a reason
    expect((await lockLedger(LOCK_DATE, 'test: unmatched charge')).errors).toBeUndefined();
    const before = await storedRecords(CLOSED_CHARGE_ID, OPEN_CHARGE_ID);
    expect(before.filter(isFrozen)).toHaveLength(1);
    expect(before).toHaveLength(2);

    const merge = await mergeCharges(CLOSED_CHARGE_ID, [OPEN_CHARGE_ID]);
    expect(merge.errors).toBeUndefined();
    await regenerate(CLOSED_CHARGE_ID);

    const after = await storedRecords(CLOSED_CHARGE_ID);
    expect(after.filter(isFrozen)).toEqual(before.filter(isFrozen));
    expect(after.map(record => record.id)).toEqual(before.map(record => record.id));

    // and a second regeneration finds nothing to do
    await regenerate(CLOSED_CHARGE_ID);
    expect(await storedRecords(CLOSED_CHARGE_ID)).toEqual(after);
  });
});
