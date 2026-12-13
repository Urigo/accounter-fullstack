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
 * records as they are. The same holds for charges in foreign currency and with VAT, whose ledgers
 * have records of their own beside the invoice's and the payment's. All data here is made up.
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

const accountsAndBusinesses: Fixture = {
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
      {
        accountNumber: ACCOUNT_NUMBER,
        currency: Currency.Usd,
        taxCategoryId: BANK_TAX_CATEGORY_ID,
        ownerId: OWNER_ID,
      },
    ],
  },
};

const fixture: Fixture = {
  ...accountsAndBusinesses,
  charges: { charges: [closed.charge, open.charge] },
  transactions: { transactions: [closed.transaction, open.transaction] },
  documents: { documents: [closed.document, open.document] },
};

/** ILS per USD on the days of the foreign currency charges below */
const USD_RATES: Record<string, number> = {
  '2024-11-18': 3.5,
  '2025-03-03': 3.6,
  '2025-03-24': 3.7,
};
const VAT_RATE_2025 = 0.18;
/** The rates on the days of the invoices with VAT, or shortly before */
const VAT_RATES: Record<string, number> = { '2024-11-18': 0.17, '2025-03-01': VAT_RATE_2025 };

type InvoiceOrPayment = {
  amount: number;
  date: string;
  currency?: Currency;
  /** VAT included in the amount */
  vat?: number;
};

/** A charge with an invoice of the supplier, a payment to it, or both. */
function supplierCharge(
  key: string,
  { invoice, payment }: { invoice?: InvoiceOrPayment; payment?: InvoiceOrPayment },
): { id: string; fixture: Fixture } {
  const id = makeUUID('charge', `merge-regenerate-${key}`);
  return {
    id,
    fixture: {
      charges: {
        charges: [
          createCharge(
            { owner_id: OWNER_ID, tax_category_id: EXPENSE_TAX_CATEGORY_ID },
            { id, user_description: `merge-regenerate ${key}` },
          ),
        ],
      },
      transactions: {
        transactions: payment
          ? [
              createTransaction(
                {
                  charge_id: id,
                  business_id: SUPPLIER_ID,
                  amount: `-${payment.amount}.00`,
                  currency: payment.currency ?? Currency.Ils,
                  event_date: payment.date,
                  is_fee: false,
                  owner_id: OWNER_ID,
                },
                {
                  id: makeUUID('transaction', `merge-regenerate-${key}`),
                  account_id: ACCOUNT_NUMBER,
                  debit_date: payment.date,
                  current_balance: '0',
                  owner_id: OWNER_ID,
                },
              ),
            ]
          : [],
      },
      documents: {
        documents: invoice
          ? [
              createDocument(
                {
                  charge_id: id,
                  creditor_id: SUPPLIER_ID,
                  debtor_id: OWNER_ID,
                  type: 'INVOICE',
                  total_amount: invoice.amount,
                  currency_code: invoice.currency ?? Currency.Ils,
                  date: invoice.date,
                  owner_id: OWNER_ID,
                },
                {
                  id: makeUUID('document', `merge-regenerate-${key}`),
                  serial_number: `MERGE-REGENERATE-${key}`,
                  vat_amount: invoice.vat ?? null,
                  owner_id: OWNER_ID,
                },
              ),
            ]
          : [],
      },
    },
  };
}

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

/** The rates are shared by all suites, so only the ones this suite added are removed. */
const addedVatRates: string[] = [];

async function setVatRates() {
  await withSuperuserClient(async client => {
    for (const [date, rate] of Object.entries(VAT_RATES)) {
      const { rowCount } = await client.query(
        `INSERT INTO ${qualifyTable('vat_value')} (date, percentage) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [date, rate],
      );
      if (rowCount === 1) {
        addedVatRates.push(date);
      }
    }
  });
}

async function removeVatRates() {
  await withSuperuserClient(client =>
    client.query(`DELETE FROM ${qualifyTable('vat_value')} WHERE date = ANY($1)`, [addedVatRates]),
  );
}

/**
 * The table has one row per date and currency and is shared by all suites: the USD row that was
 * there is put back.
 */
const previousUsdRates = new Map<string, { rate: string; source: string }>();

async function setUsdRates() {
  await withSuperuserClient(async client => {
    for (const [date, rate] of Object.entries(USD_RATES)) {
      const { rows } = await client.query<{ rate: string; source: string }>(
        `SELECT rate, source FROM ${qualifyTable('fiat_exchange_rates')}
         WHERE exchange_date = $1 AND currency = 'USD'`,
        [date],
      );
      if (rows[0]) {
        previousUsdRates.set(date, rows[0]);
      }
      await client.query(
        `INSERT INTO ${qualifyTable('fiat_exchange_rates')} (exchange_date, currency, rate, source)
         VALUES ($1, 'USD', $2, 'UPLOAD')
         ON CONFLICT (exchange_date, currency) DO UPDATE SET rate = EXCLUDED.rate`,
        [date, rate],
      );
    }
  });
}

async function restoreUsdRates() {
  await withSuperuserClient(async client => {
    for (const date of Object.keys(USD_RATES)) {
      const previous = previousUsdRates.get(date);
      await (previous
        ? client.query(
            `UPDATE ${qualifyTable('fiat_exchange_rates')} SET rate = $2, source = $3
             WHERE exchange_date = $1 AND currency = 'USD'`,
            [date, previous.rate, previous.source],
          )
        : client.query(
            `DELETE FROM ${qualifyTable('fiat_exchange_rates')}
             WHERE exchange_date = $1 AND currency = 'USD'`,
            [date],
          ));
    }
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

  await setUsdRates();
  await setVatRates();

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

async function insert(toInsert: Fixture) {
  await withSuperuserClient(async client => {
    try {
      await client.query('BEGIN');
      await insertFixture(client, toInsert, OWNER_ID);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

beforeEach(async () => {
  await removeFixture();
  await insert(fixture);
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await restoreUsdRates();
  await removeVatRates();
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

type Merged = ReturnType<typeof supplierCharge>;

/** What was stored, apart from ids and timestamps, in an order that does not depend on them. */
const contentOf = (records: StoredRecord[]) =>
  records
    .map(({ id: _id, charge_id: _charge, created_at: _created, updated_at: _updated, ...rest }) =>
      JSON.stringify(rest),
    )
    .sort();

/** Debit less credit per account, in the local currency, rounded to agorot. */
function netByAccount(records: StoredRecord[]): Record<string, number> {
  const net: Record<string, number> = {};
  for (const side of ['debit', 'credit'] as const) {
    for (const slot of [1, 2]) {
      for (const record of records) {
        const account = record[`${side}_entity${slot}`] as string | null;
        if (account) {
          const amount = Number(record[`${side}_local_amount${slot}`] ?? 0);
          net[account] = (net[account] ?? 0) + (side === 'debit' ? amount : -amount);
        }
      }
    }
  }
  return Object.fromEntries(
    Object.entries(net).map(([account, amount]) => [account, Math.round(amount * 100) / 100 + 0]),
  );
}

async function mergeAndRegenerate(base: Merged, merged: Merged): Promise<StoredRecord[]> {
  expect((await mergeCharges(base.id, [merged.id])).errors).toBeUndefined();
  await regenerate(base.id);
  const after = await storedRecords(base.id, merged.id);
  expect(after.every(record => record.charge_id === base.id)).toBe(true);
  // a second regeneration finds nothing to do
  await regenerate(base.id);
  expect(await storedRecords(base.id)).toEqual(after);
  return after;
}

async function insertAndRegenerate(...charges: Merged[]): Promise<StoredRecord[]> {
  // in one fixture: each one stores the bank account anew, and a charge whose transactions are of
  // two accounts is an internal transfer
  await removeFixture();
  await insert({
    ...accountsAndBusinesses,
    charges: { charges: charges.flatMap(({ fixture }) => fixture.charges?.charges ?? []) },
    transactions: {
      transactions: charges.flatMap(({ fixture }) => fixture.transactions?.transactions ?? []),
    },
    documents: { documents: charges.flatMap(({ fixture }) => fixture.documents?.documents ?? []) },
  });
  for (const charge of charges) {
    await regenerate(charge.id);
  }
  return storedRecords(...charges.map(charge => charge.id));
}

describe('merging charges in foreign currency or with VAT, then regenerating', () => {
  const USD = Currency.Usd;

  it('keeps what each charge booked when one of the two is in foreign currency', async () => {
    const local = supplierCharge('local', {
      invoice: { amount: 500, date: '2025-03-10' },
      payment: { amount: 500, date: '2025-03-12' },
    });
    const foreign = supplierCharge('foreign', {
      invoice: { amount: 1000, date: '2025-03-03', currency: USD },
      payment: { amount: 1000, date: '2025-03-24', currency: USD },
    });
    const before = await insertAndRegenerate(local, foreign);

    const after = await mergeAndRegenerate(local, foreign);

    expect(contentOf(after)).toEqual(contentOf(before));
    expect(netByAccount(after)).toMatchObject({
      // the difference of the rates is booked to the expense
      [EXPENSE_TAX_CATEGORY_ID]: 500 + 3700,
      [BANK_TAX_CATEGORY_ID]: -500 - 3700,
      [SUPPLIER_ID]: 0,
    });
  });

  it('books the exchange rate difference once a foreign invoice and its payment are together', async () => {
    const invoice = supplierCharge('usd-invoice', {
      invoice: { amount: 1000, date: '2025-03-03', currency: USD },
    });
    const payment = supplierCharge('usd-payment', {
      payment: { amount: 1000, date: '2025-03-24', currency: USD },
    });
    const before = await insertAndRegenerate(invoice, payment);
    expect(netByAccount(before)[SUPPLIER_ID]).toBe(100);

    const after = await mergeAndRegenerate(invoice, payment);

    expect(after).toHaveLength(before.length + 1);
    expect(netByAccount(after)).toMatchObject({
      [EXPENSE_TAX_CATEGORY_ID]: 3700,
      [BANK_TAX_CATEGORY_ID]: -3700,
      [SUPPLIER_ID]: 0,
    });
  });

  it('keeps the VAT when the charge of the invoice is merged with the one that paid it', async () => {
    const vat = 1000 * VAT_RATE_2025;
    const invoice = supplierCharge('vat-invoice', {
      invoice: { amount: 1000 + vat, vat, date: '2025-03-10' },
    });
    const payment = supplierCharge('vat-payment', {
      payment: { amount: 1000 + vat, date: '2025-03-12' },
    });
    const before = await insertAndRegenerate(invoice, payment);

    // the charge with VAT is the one merged away
    const after = await mergeAndRegenerate(payment, invoice);

    expect(contentOf(after)).toEqual(contentOf(before));
    const { [SUPPLIER_ID]: supplier, ...net } = netByAccount(after);
    expect(supplier).toBe(0);
    expect(net[EXPENSE_TAX_CATEGORY_ID]).toBe(1000);
    expect(net[BANK_TAX_CATEGORY_ID]).toBe(-1000 - vat);
    // the VAT is on an account of its own
    expect(Object.values(net)).toContain(vat);
  });

  it('keeps the VAT of one charge apart from another charge without VAT', async () => {
    const vat = 1000 * VAT_RATE_2025;
    const withVat = supplierCharge('with-vat', {
      invoice: { amount: 1000 + vat, vat, date: '2025-03-10' },
      payment: { amount: 1000 + vat, date: '2025-03-12' },
    });
    const withoutVat = supplierCharge('without-vat', {
      invoice: { amount: 300, date: '2025-03-14' },
      payment: { amount: 300, date: '2025-03-16' },
    });
    const before = await insertAndRegenerate(withVat, withoutVat);

    const after = await mergeAndRegenerate(withoutVat, withVat);

    expect(contentOf(after)).toEqual(contentOf(before));
    expect(netByAccount(after)).toMatchObject({ [EXPENSE_TAX_CATEGORY_ID]: 1300, [SUPPLIER_ID]: 0 });
  });

  describe('with the invoice in a locked year and its payment in the open one', () => {
    async function closeYearAndMerge(invoice: Merged, payment: Merged) {
      const before = await insertAndRegenerate(invoice, payment);
      // the invoice is unpaid when the year is closed, so it is closed over it with a reason
      expect((await lockLedger(LOCK_DATE, 'test: unpaid invoice')).errors).toBeUndefined();
      const locked = await storedRecords(invoice.id, payment.id);
      const frozen = locked.filter(isFrozen);
      expect(frozen.length).toBeGreaterThan(0);
      expect(frozen.every(record => record.charge_id === invoice.id)).toBe(true);

      // the locked records may not move
      const refused = await mergeCharges(payment.id, [invoice.id]);
      expect(JSON.stringify(refused)).toContain('has locked ledger records');
      expect(await storedRecords(invoice.id, payment.id)).toEqual(locked);

      const after = await mergeAndRegenerate(invoice, payment);
      expect(after.filter(isFrozen)).toEqual(frozen);
      return { before, after };
    }

    it('dates the exchange rate difference in the open year', async () => {
      const { before, after } = await closeYearAndMerge(
        supplierCharge('locked-usd-invoice', {
          invoice: { amount: 1000, date: '2024-11-18', currency: USD },
        }),
        supplierCharge('open-usd-payment', {
          payment: { amount: 1000, date: '2025-03-24', currency: USD },
        }),
      );

      // the payment and the difference of the rates, and no reversal of the invoice
      expect(after).toHaveLength(before.length + 1);
      const open = after.filter(record => !isFrozen(record));
      expect(open).toHaveLength(2);
      expect(netByAccount(open)[EXPENSE_TAX_CATEGORY_ID]).toBe(200);
      expect(netByAccount(after)).toMatchObject({
        [EXPENSE_TAX_CATEGORY_ID]: 3700,
        [BANK_TAX_CATEGORY_ID]: -3700,
        [SUPPLIER_ID]: 0,
      });
    });

    it('leaves the VAT where it was reported', async () => {
      const { before, after } = await closeYearAndMerge(
        supplierCharge('locked-vat-invoice', {
          invoice: { amount: 1170, vat: 170, date: '2024-11-18' },
        }),
        supplierCharge('open-vat-payment', { payment: { amount: 1170, date: '2025-03-12' } }),
      );

      expect(after).toHaveLength(before.length);
      const net = netByAccount(after);
      expect(net[SUPPLIER_ID]).toBe(0);
      expect(net[EXPENSE_TAX_CATEGORY_ID]).toBe(1000);
      expect(Object.values(net)).toContain(170);
      // nothing about the VAT is booked in the open year
      expect(netByAccount(after.filter(record => !isFrozen(record)))).toEqual({
        [SUPPLIER_ID]: 1170,
        [BANK_TAX_CATEGORY_ID]: -1170,
      });
    });
  });
});
