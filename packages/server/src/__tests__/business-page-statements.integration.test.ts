import { createYoga } from 'graphql-yoga';
import pg from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { TestDatabase } from './helpers/db-setup.js';
import { clientQuery, extra, fewestStatements } from './helpers/statement-count.js';
import { insertFixture } from './helpers/fixture-loader.js';
import type { Fixture } from './helpers/fixture-types.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * What the business page, and the balance report, cost the database, per request.
 *
 * Each query the page sends (the page itself and the tabs that load data of their own) runs here
 * as the client sends it: the text comes from the client's compiled Relay documents, so a field the
 * client adds is measured too. Two suppliers share everything but their number of charges, 2 and
 * 20. For every query:
 *
 * - **No statement per row.** Both suppliers cost the same number of statements. A field that reads
 *   the database once per charge, transaction, document or ledger record (an N+1) breaks this.
 * - **A budget.** The count must not pass the one recorded below. Each statement is a round trip
 *   on the request's connection, so a new one costs every page load. When a change lowers a count,
 *   lower its budget with it; raising one needs a reason in the pull request.
 *
 * The count is every statement the request's connections send, the session setup and the
 * transaction's BEGIN and COMMIT included.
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
                throw new Error(`${String(key)} is stubbed in the business page statements test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);
vi.mock('@accounter/shaam6111-generator', unbuiltPackageStub);

const ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'business-page-statements-user');
const EXPENSE_TAX_CATEGORY_ID = makeUUID('tax-category', 'business-page-statements-expense');
const BANK_TAX_CATEGORY_ID = makeUUID('tax-category', 'business-page-statements-bank');
const ACCOUNT_NUMBER = 'BUSINESS-PAGE-STATEMENTS-BANK';
const TAG_ID = makeUUID('tag', 'business-page-statements-tag');

type Supplier = { id: string; name: string; charges: number };
const SMALL: Supplier = {
  id: makeUUID('business', 'business-page-statements-small'),
  name: 'Statements Small Supplier',
  charges: 2,
};
const LARGE: Supplier = {
  id: makeUUID('business', 'business-page-statements-large'),
  name: 'Statements Large Supplier',
  charges: 20,
};
const SUPPLIERS = [SMALL, LARGE];

function chargeIdsOf(supplier: Supplier): string[] {
  return Array.from({ length: supplier.charges }, (_, i) =>
    makeUUID('charge', `${supplier.name}-${i}`),
  );
}
const ALL_CHARGE_IDS = SUPPLIERS.flatMap(chargeIdsOf);

/** Each supplier's charges: a bank payment each, an invoice on every other one. */
function buildFixture(): Fixture {
  const charges: ReturnType<typeof createCharge>[] = [];
  const transactions: ReturnType<typeof createTransaction>[] = [];
  const documents: ReturnType<typeof createDocument>[] = [];
  for (const supplier of SUPPLIERS) {
    chargeIdsOf(supplier).forEach((chargeId, i) => {
      const day = String(i + 1).padStart(2, '0');
      charges.push(
        createCharge(
          { owner_id: ADMIN_ID, tax_category_id: EXPENSE_TAX_CATEGORY_ID },
          { id: chargeId, user_description: `${supplier.name} ${i}` },
        ),
      );
      transactions.push(
        createTransaction(
          {
            charge_id: chargeId,
            business_id: supplier.id,
            amount: '-100.00',
            currency: Currency.Ils,
            event_date: `2025-03-${day}`,
            is_fee: false,
            owner_id: ADMIN_ID,
          },
          {
            id: makeUUID('transaction', `${supplier.name}-${i}`),
            account_id: ACCOUNT_NUMBER,
            debit_date: `2025-03-${day}`,
            current_balance: '0',
            owner_id: ADMIN_ID,
          },
        ),
      );
      if (i % 2 === 0) {
        documents.push(
          createDocument(
            {
              charge_id: chargeId,
              creditor_id: supplier.id,
              debtor_id: ADMIN_ID,
              type: 'INVOICE',
              total_amount: 100,
              currency_code: Currency.Ils,
              date: `2025-03-${day}`,
              owner_id: ADMIN_ID,
            },
            {
              id: makeUUID('document', `${supplier.name}-${i}`),
              serial_number: `STATEMENTS-${supplier.charges}-${i}`,
              vat_amount: 0,
              owner_id: ADMIN_ID,
            },
          ),
        );
      }
    });
  }
  return {
    businesses: {
      businesses: [
        createBusiness({ id: ADMIN_ID, name: 'Admin Business', country: CountryCode.Israel }),
        ...SUPPLIERS.map(supplier =>
          createBusiness({
            id: supplier.id,
            name: supplier.name,
            country: CountryCode.Israel,
            ownerId: ADMIN_ID,
          }),
        ),
      ],
    },
    taxCategories: {
      taxCategories: [
        createTaxCategory({ id: EXPENSE_TAX_CATEGORY_ID, name: 'Statements Expenses', ownerId: ADMIN_ID }),
        createTaxCategory({ id: BANK_TAX_CATEGORY_ID, name: 'Statements Bank', ownerId: ADMIN_ID }),
      ],
    },
    accounts: {
      accounts: [
        createFinancialAccount({ accountNumber: ACCOUNT_NUMBER, type: 'BANK_ACCOUNT', ownerId: ADMIN_ID }),
      ],
    },
    accountTaxCategories: {
      mappings: [
        {
          accountNumber: ACCOUNT_NUMBER,
          currency: Currency.Ils,
          taxCategoryId: BANK_TAX_CATEGORY_ID,
          ownerId: ADMIN_ID,
        },
      ],
    },
    charges: { charges },
    transactions: { transactions },
    documents: { documents },
  };
}

/** Two ledger records per charge (the expense, then its payment) and a tag on every charge. */
async function insertLedgerAndTags(client: pg.PoolClient): Promise<void> {
  // The transactions' account is read as a bank account.
  await client.query(
    `INSERT INTO ${qualifyTable('financial_bank_accounts')} (id, bank_number, branch_number, owner_id)
     SELECT id, 12, 600, owner_id FROM ${qualifyTable('financial_accounts')}
     WHERE account_number = $1
     ON CONFLICT DO NOTHING`,
    [ACCOUNT_NUMBER],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('tags')} (id, name, owner_id) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [TAG_ID, 'Statements tag', ADMIN_ID],
  );
  for (const supplier of SUPPLIERS) {
    for (const [i, chargeId] of chargeIdsOf(supplier).entries()) {
      const date = `2025-03-${String(i + 1).padStart(2, '0')}`;
      await client.query(
        `INSERT INTO ${qualifyTable('charge_tags')} (charge_id, tag_id, owner_id) VALUES ($1, $2, $3)`,
        [chargeId, TAG_ID, ADMIN_ID],
      );
      for (const [debit, credit] of [
        [EXPENSE_TAX_CATEGORY_ID, supplier.id],
        [supplier.id, BANK_TAX_CATEGORY_ID],
      ]) {
        await client.query(
          `INSERT INTO ${qualifyTable('ledger_records')} (owner_id, charge_id, debit_entity1,
             debit_local_amount1, credit_entity1, credit_local_amount1, currency, invoice_date,
             value_date, description)
           VALUES ($1, $2, $3, 100, $4, 100, 'ILS', $5, $5, 'statements test')`,
          [ADMIN_ID, chargeId, debit, credit, date],
        );
      }
    }
  }
}

// ── The client's documents ───────────────────────────────────────────────────

type PageQuery = {
  name: string;
  variables: (supplier: Supplier) => Record<string, unknown>;
  /** Statements per request, recorded when this test was written (see the file's comment). */
  budget: number;
};

const PAGE_QUERIES: PageQuery[] = [
  { name: 'BusinessQuery', variables: s => ({ businessId: s.id }), budget: 10 },
  {
    name: 'FilteredChargesQuery',
    variables: s => ({
      filters: { byBusinesses: [s.id], byOwners: [ADMIN_ID], sortBy: { field: 'DATE', asc: false } },
      first: 30,
    }),
    budget: 26,
  },
  { name: 'TransactionsSectionQuery', variables: s => ({ businessId: s.id }), budget: 12 },
  // one of them finds the possible duplicates of all the listed documents
  { name: 'RecentBusinessDocsQuery', variables: s => ({ businessId: s.id, limit: 50 }), budget: 17 },
  {
    name: 'LedgerSectionQuery',
    variables: s => ({ financialEntityIds: [s.id], ownerIds: [ADMIN_ID] }),
    budget: 10,
  },
  {
    name: 'BusinessExtendedInfoQuery',
    // as the page asks: all years (no from date, so no opening balance to compute)
    variables: s => ({
      filters: { businessIDs: [s.id], ownerIds: [ADMIN_ID] },
      withOpening: true,
    }),
    budget: 11,
  },
  // The balance report, narrowed to the supplier: its figures, what is behind them, and the same
  // for an open period, with its transactions.
  { name: 'BalanceReportQuery', variables: s => ({ filters: balanceFilters(s) }), budget: 9 },
  { name: 'BalanceReportDailyQuery', variables: s => ({ filters: balanceFilters(s) }), budget: 9 },
  {
    name: 'BalanceReportDetailsRangeQuery',
    variables: s => ({ filters: balanceFilters(s) }),
    budget: 11,
  },
  {
    name: 'BalanceReportDetailsPeriodQuery',
    variables: s => ({ filters: balanceFilters(s) }),
    budget: 16,
  },
];

function balanceFilters(supplier: Supplier): Record<string, unknown> {
  return {
    ownerId: ADMIN_ID,
    fromDate: '2025-02-01',
    toDate: '2025-04-30',
    includedCounterparties: [supplier.id],
  };
}

// ── Harness ─────────────────────────────────────────────────────────────────

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute(name: string, variables: Record<string, unknown>): Promise<unknown> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ operationName: name, query: clientQuery(name), variables }),
  });
  const json = (await response.json()) as { data?: unknown; errors?: unknown[] };
  expect(json.errors, `${name} answered with errors`).toBeUndefined();
  return json.data;
}

async function withAdminClient<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [ADMIN_ID]);
    return await fn(client);
  } finally {
    client.release();
  }
}

async function removeFixture(): Promise<void> {
  await withAdminClient(async client => {
    for (const table of ['ledger_records', 'charge_tags', 'documents', 'transactions']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE charge_id = ANY($1)`, [
        ALL_CHARGE_IDS,
      ]);
    }
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [
      ALL_CHARGE_IDS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('tags')} WHERE id = $1`, [TAG_ID]);
    await client.query(
      `DELETE FROM ${qualifyTable('financial_bank_accounts')} WHERE id IN (
         SELECT id FROM ${qualifyTable('financial_accounts')} WHERE account_number = $1)`,
      [ACCOUNT_NUMBER],
    );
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
    const supplierIds = SUPPLIERS.map(supplier => supplier.id);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [supplierIds]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      [...supplierIds, EXPENSE_TAX_CATEGORY_ID, BANK_TAX_CATEGORY_ID],
    ]);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeFixture();

  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
       ON CONFLICT DO NOTHING`,
      [ADMIN_ID],
    );
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner') ON CONFLICT DO NOTHING`,
      [USER_ID, ADMIN_ID],
    );
    await insertFixture(client, buildFixture(), ADMIN_ID);
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [ADMIN_ID]);
    await insertLedgerAndTags(client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeFixture();
  await withAdminClient(client =>
    client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER_ID]),
  );
});

describe('business page statements per request', () => {
  it.each(PAGE_QUERIES)('$name: the same for 2 charges and 20, within its budget', async query => {
    // Once first, so caches that live past a request (the admin context) are warm for both.
    await execute(query.name, query.variables(SMALL));

    const small = await fewestStatements(
      () => execute(query.name, query.variables(SMALL)),
      query.budget,
    );
    const large = await fewestStatements(
      () => execute(query.name, query.variables(LARGE)),
      small.length,
    );

    // More rows may not cost more statements. The reverse is allowed: with two rows a loader's
    // reads can still land in two batches on every run, which costs a statement or two and grows
    // with nothing.
    expect(
      large.length,
      `${query.name}: a statement per row (${SMALL.charges} charges: ${small.length}, ` +
        `${LARGE.charges} charges: ${large.length}). Only with ${LARGE.charges}:\n` +
        extra(large, small).join('\n') +
        `\nOnly with ${SMALL.charges}:\n` +
        extra(small, large).join('\n'),
    ).toBeLessThanOrEqual(small.length);
    const cheapest = large.length < small.length ? large : small;
    expect(
      cheapest.length,
      `${query.name}: statements per request\n${cheapest.join('\n')}`,
    ).toBeLessThanOrEqual(query.budget);
  });
});

type BalanceReportAnswer = {
  balanceReport: {
    periods: { key: string; totals: { transactionsCount: number } }[];
    total: {
      byCurrency: { currency: string; expense: { raw: number }; income: { raw: number } }[];
      transactionsCount: number;
    };
  };
};

type Share = { amount: { raw: number }; transactionsCount: number };
type BalanceReportDetailsAnswer = {
  balanceReport: {
    transactions: { transaction: { id: string } }[];
    expenseByCounterparty: (Share & { counterparty: { id: string } | null })[];
    expenseByTag: (Share & { tag: { id: string } | null })[];
  };
};

describe('balance report filters', () => {
  const total = async (filters: Record<string, unknown>) => {
    const data = (await execute('BalanceReportQuery', {
      filters: { ownerId: ADMIN_ID, fromDate: '2025-02-01', toDate: '2025-04-30', ...filters },
    })) as BalanceReportAnswer;
    return data.balanceReport;
  };
  const suppliers = SUPPLIERS.map(supplier => supplier.id);

  it('sums a counterparty in its original currency, and keeps the empty months', async () => {
    const { periods, total: sum } = await total({ includedCounterparties: [LARGE.id] });
    expect(periods.map(({ key, totals }) => [key, totals.transactionsCount])).toEqual([
      ['2025-02', 0],
      ['2025-03', LARGE.charges],
      ['2025-04', 0],
    ]);
    expect(sum.byCurrency).toMatchObject([
      { currency: 'ILS', income: { raw: 0 }, expense: { raw: -100 * LARGE.charges } },
    ]);
  });

  it('leaves out counterparties, tags and the own accounts it is told to', async () => {
    const count = async (filters: Record<string, unknown>) =>
      (await total(filters)).total.transactionsCount;
    const both = SMALL.charges + LARGE.charges;
    const all = await count({});
    expect(all).toBeGreaterThanOrEqual(both);
    expect(await count({ excludedCounterparties: suppliers })).toBe(all - both);
    expect(await count({ includedTags: [TAG_ID] })).toBe(both);
    expect(await count({ excludedTags: [TAG_ID] })).toBe(all - both);
    expect(await count({ includedTags: [TAG_ID], internalBusinessIds: [LARGE.id] })).toBe(
      SMALL.charges,
    );
    expect(
      await count({
        includedTags: [TAG_ID],
        internalBusinessIds: [LARGE.id],
        includeInternalTransfers: true,
      }),
    ).toBe(both);
  });

  it('lists the transactions its figures count', async () => {
    const { balanceReport } = (await execute('BalanceReportDetailsPeriodQuery', {
      filters: balanceFilters(SMALL),
    })) as BalanceReportDetailsAnswer;
    expect(balanceReport.transactions.map(({ transaction }) => transaction.id).sort()).toEqual(
      Array.from({ length: SMALL.charges }, (_, i) =>
        makeUUID('transaction', `${SMALL.name}-${i}`),
      ).sort(),
    );
  });

  it('splits its expense by counterparty and by tag', async () => {
    const { balanceReport } = (await execute('BalanceReportDetailsRangeQuery', {
      filters: { ...balanceFilters(SMALL), includedCounterparties: suppliers },
    })) as BalanceReportDetailsAnswer;
    expect(
      balanceReport.expenseByCounterparty.map(share => [
        share.counterparty?.id,
        share.transactionsCount,
      ]),
    ).toEqual([
      [LARGE.id, LARGE.charges],
      [SMALL.id, SMALL.charges],
    ]);
    expect(
      balanceReport.expenseByTag.map(share => [share.tag?.id, share.transactionsCount]),
    ).toEqual([[TAG_ID, LARGE.charges + SMALL.charges]]);
  });
});
