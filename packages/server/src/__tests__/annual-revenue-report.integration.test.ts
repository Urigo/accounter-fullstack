import { createRequire } from 'node:module';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createYoga } from 'graphql-yoga';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { TestDatabase } from './helpers/db-setup.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Annual revenue report end to end: ledger records → `annualRevenueReport` query, reconciled with
 * the Profit & Loss report's revenue line, through the real application with a dev-bypass identity.
 *
 * The books (all in 2019, a year no other suite writes to):
 * - an Israeli customer invoiced 10,000 + 1,700 VAT (debit customer 11,700, credit revenue 10,000,
 *   credit VAT 1,700), then credited 1,000 + 170 VAT, and billed 2,000 on the "other revenue" sort
 *   code (800)
 * - a US customer invoiced 1,000 USD (3,600 ILS), with no VAT
 * - a cross-year invoice from the US customer, booked into 2019 through the income-to-collect
 *   account and paid in 2020 (two ledger records, only the first of which is revenue)
 * - revenue booked against a bank account, on a charge with no customer: unattributed
 * - revenue on the second credit and debit sides, a net-zero 800 / 810 reclass, a bank-opposite
 *   record whose charge names its customer next to the owner, and another owner's revenue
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
                throw new Error(`${String(key)} is stubbed in the annual revenue test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'annual-revenue-user');
const YEAR = 2019;
const OTHER_OWNER_ID = makeUUID('annual-revenue-test', 'other-owner');

const id = (name: string) => makeUUID('annual-revenue-test', name);

const SORT_CODES = [
  { key: 800, name: 'Other revenue' },
  { key: 810, name: 'Revenue' },
  { key: 9201, name: 'Annual revenue test: output VAT' },
  { key: 9202, name: 'Annual revenue test: banks' },
  { key: 9203, name: 'Annual revenue test: income to collect' },
];

/** Non-business entities (tax categories) */
const CATEGORIES = {
  revenue: { sortCode: 810 },
  otherRevenue: { sortCode: 800 },
  vat: { sortCode: 9201 },
  bank: { sortCode: 9202 },
  incomeToCollect: { sortCode: 9203 },
} as const;
/** Customers (businesses), with the country that groups their revenue */
const CUSTOMERS = {
  israeliCustomer: { country: 'ISR' },
  usCustomer: { country: 'USA' },
} as const;
type EntityName = keyof typeof CATEGORIES | keyof typeof CUSTOMERS;

const CHARGES = {
  israeli: id('charge-israeli'),
  israeliCredit: id('charge-israeli-credit'),
  israeliOther: id('charge-israeli-other'),
  us: id('charge-us'),
  crossYear: id('charge-cross-year'),
  unattributed: id('charge-unattributed'),
  credit2: id('charge-revenue-on-credit2'),
  debit2: id('charge-revenue-on-debit2'),
  reclass: id('charge-reclass'),
  ownerAndCustomer: id('charge-owner-and-customer'),
  ownerOpposite: id('charge-owner-opposite'),
};
const OTHER_OWNER_CHARGE_ID = id('charge-other-owner');

const ANNUAL_REVENUE_QUERY = /* GraphQL */ `
  query AnnualRevenueIntegration($year: Int!, $adminBusinessId: UUID) {
    annualRevenueReport(filters: { year: $year, adminBusinessId: $adminBusinessId }) {
      year
      countries {
        code
        revenueLocal {
          raw
        }
        clients {
          id
          name
          revenueLocal {
            raw
          }
          records {
            chargeId
            revenueLocal {
              raw
            }
            revenueDefaultForeign {
              raw
            }
          }
        }
      }
      unattributedRevenueLocal {
        raw
      }
      unattributedRecords {
        chargeId
        revenueLocal {
          raw
        }
      }
    }
  }
`;

const PROFIT_AND_LOSS_QUERY = /* GraphQL */ `
  query AnnualRevenueIntegrationProfitAndLoss($year: Int!) {
    profitAndLossReport(reportYear: $year, referenceYears: []) {
      report {
        revenue {
          amount {
            raw
          }
        }
      }
    }
  }
`;

type AnnualRevenueResponse = {
  annualRevenueReport: {
    year: number;
    countries: Array<{
      code: string;
      revenueLocal: { raw: number };
      clients: Array<{
        id: string;
        name: string;
        revenueLocal: { raw: number };
        records: Array<{
          chargeId: string;
          revenueLocal: { raw: number };
          revenueDefaultForeign: { raw: number };
        }>;
      }>;
    }>;
    unattributedRevenueLocal: { raw: number };
    unattributedRecords: Array<{ chargeId: string; revenueLocal: { raw: number } }>;
  };
};
type ProfitAndLossResponse = {
  profitAndLossReport: { report: { revenue: { amount: { raw: number } } } };
};
type GraphQLResponse<T> = { data?: T; errors?: Array<{ message: string }> };

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

async function execute<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json()) as GraphQLResponse<T>;
  expect(json.errors).toBeUndefined();
  return json.data!;
}

async function withAdminClient<T>(
  fn: (client: import('pg').PoolClient) => Promise<T>,
): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [ADMIN_ID]);
    return await fn(client);
  } finally {
    client.release();
  }
}

type Side = { entity: EntityName; local: number; foreign?: number };
async function insertLedgerRecord(
  client: import('pg').PoolClient,
  chargeId: string,
  record: {
    invoiceDate: string;
    valueDate?: string;
    currency?: 'ILS' | 'USD';
    debit: [Side] | [Side, Side];
    credit: [Side] | [Side, Side];
  },
) {
  const [debit1, debit2] = record.debit;
  const [credit1, credit2] = record.credit;
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, currency, invoice_date, value_date,
        debit_entity1, debit_local_amount1, debit_foreign_amount1,
        debit_entity2, debit_local_amount2, debit_foreign_amount2,
        credit_entity1, credit_local_amount1, credit_foreign_amount1,
        credit_entity2, credit_local_amount2, credit_foreign_amount2)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
    [
      ADMIN_ID,
      chargeId,
      record.currency ?? 'ILS',
      record.invoiceDate,
      record.valueDate ?? record.invoiceDate,
      id(debit1.entity),
      debit1.local,
      debit1.foreign ?? null,
      debit2 ? id(debit2.entity) : null,
      debit2?.local ?? null,
      debit2?.foreign ?? null,
      id(credit1.entity),
      credit1.local,
      credit1.foreign ?? null,
      credit2 ? id(credit2.entity) : null,
      credit2?.local ?? null,
      credit2?.foreign ?? null,
    ],
  );
}

async function removeFixture() {
  await withAdminClient(async client => {
    const chargeIds = Object.values(CHARGES);
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = ANY($1)`, [
      chargeIds,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('transactions')} WHERE charge_id = ANY($1)`, [
      chargeIds,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('transactions_raw_list')} WHERE id = $1`, [
      id('transaction-source'),
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_accounts')} WHERE id = $1`, [
      id('transaction-account'),
    ]);
    await client.query(`DELETE FROM ${qualifyTable('documents')} WHERE charge_id = ANY($1)`, [
      chargeIds,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [chargeIds]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      Object.keys(CUSTOMERS).map(id),
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      [...Object.keys(CATEGORIES), ...Object.keys(CUSTOMERS)].map(id),
    ]);
  });
}

async function removeOtherOwner() {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [OTHER_OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
      OTHER_OWNER_CHARGE_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [
      OTHER_OWNER_CHARGE_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OTHER_OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OTHER_OWNER_ID,
    ]);
  } finally {
    client.release();
  }
}

/** Revenue of another business in the same year, which the report must not read */
async function seedOtherOwner() {
  await removeOtherOwner();
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OTHER_OWNER_ID]);
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Annual revenue test other owner', 'business', NULL)`,
      [OTHER_OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
      [OTHER_OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
      [OTHER_OWNER_CHARGE_ID, OTHER_OWNER_ID, 'annual revenue test, other owner'],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, currency, invoice_date, value_date,
          debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
       VALUES ($1, $2, 'ILS', '2019-08-01', '2019-08-01', $3, 5000, $4, 5000)`,
      [OTHER_OWNER_ID, OTHER_OWNER_CHARGE_ID, id('israeliCustomer'), id('revenue')],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function seedFixture() {
  // the other owner's ledger record points at this owner's entities: remove it first
  await removeOtherOwner();
  await removeFixture();
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [ADMIN_ID]);
    // The seeded admin's `businesses_admin` row is shared with other suites running in parallel,
    // which may create or delete it: ensure it before every test, and never delete it.
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
       ON CONFLICT DO NOTHING`,
      [ADMIN_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner') ON CONFLICT DO NOTHING`,
      [USER_ID, ADMIN_ID],
    );
    // Sort codes are shared with other suites (810 in particular): add, never remove
    for (const { key, name } of SORT_CODES) {
      await client.query(
        `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES ($1, $2, $3)
         ON CONFLICT (key, owner_id) DO NOTHING`,
        [key, name, ADMIN_ID],
      );
    }
    for (const [name, { sortCode }] of Object.entries(CATEGORIES)) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
         VALUES ($1, $2, 'tax_category', $3, $4)`,
        [id(name), `Annual revenue test ${name}`, ADMIN_ID, sortCode],
      );
    }
    for (const [name, { country }] of Object.entries(CUSTOMERS)) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'business', $3)`,
        [id(name), `Annual revenue test ${name}`, ADMIN_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, owner_id, country) VALUES ($1, $2, $3)`,
        [id(name), ADMIN_ID, country],
      );
    }
    for (const chargeId of Object.values(CHARGES)) {
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
        [chargeId, ADMIN_ID, 'annual revenue test'],
      );
    }
    // the cross-year charge has a document, which is what names its customer
    await client.query(
      `INSERT INTO ${qualifyTable('documents')} (type, owner_id, charge_id, debtor_id, creditor_id)
       VALUES ('INVOICE', $1, $2, $3, $1)`,
      [ADMIN_ID, CHARGES.crossYear, id('usCustomer')],
    );

    // Israeli customer: 10,000 + 1,700 VAT
    await insertLedgerRecord(client, CHARGES.israeli, {
      invoiceDate: '2019-03-10',
      debit: [{ entity: 'israeliCustomer', local: 11_700 }],
      credit: [
        { entity: 'revenue', local: 10_000 },
        { entity: 'vat', local: 1700 },
      ],
    });
    // ... credited 1,000 + 170 VAT
    await insertLedgerRecord(client, CHARGES.israeliCredit, {
      invoiceDate: '2019-06-01',
      debit: [
        { entity: 'revenue', local: 1000 },
        { entity: 'vat', local: 170 },
      ],
      credit: [{ entity: 'israeliCustomer', local: 1170 }],
    });
    // ... and 2,000 on the other revenue sort code
    await insertLedgerRecord(client, CHARGES.israeliOther, {
      invoiceDate: '2019-05-01',
      debit: [{ entity: 'israeliCustomer', local: 2000 }],
      credit: [{ entity: 'otherRevenue', local: 2000 }],
    });
    // US customer: 1,000 USD, no VAT
    await insertLedgerRecord(client, CHARGES.us, {
      invoiceDate: '2019-04-10',
      currency: 'USD',
      debit: [{ entity: 'usCustomer', local: 3600, foreign: 1000 }],
      credit: [{ entity: 'revenue', local: 3600, foreign: 1000 }],
    });
    // Cross-year: earned in 2019 against income to collect, invoiced and paid in 2020
    await insertLedgerRecord(client, CHARGES.crossYear, {
      invoiceDate: '2019-12-31',
      valueDate: '2020-02-10',
      debit: [{ entity: 'incomeToCollect', local: 4000 }],
      credit: [{ entity: 'revenue', local: 4000 }],
    });
    await insertLedgerRecord(client, CHARGES.crossYear, {
      invoiceDate: '2020-02-10',
      debit: [{ entity: 'usCustomer', local: 4000 }],
      credit: [{ entity: 'incomeToCollect', local: 4000 }],
    });
    // No customer anywhere: a bank account opposite the revenue, and nothing on the charge
    await insertLedgerRecord(client, CHARGES.unattributed, {
      invoiceDate: '2019-07-01',
      debit: [{ entity: 'bank', local: 500 }],
      credit: [{ entity: 'revenue', local: 500 }],
    });
    // Revenue on the second credit side: debit customer 1,170, credit VAT 170, credit revenue 1,000
    await insertLedgerRecord(client, CHARGES.credit2, {
      invoiceDate: '2019-08-15',
      debit: [{ entity: 'israeliCustomer', local: 1170 }],
      credit: [
        { entity: 'vat', local: 170 },
        { entity: 'revenue', local: 1000 },
      ],
    });
    // ... and on the second debit side (a credit note): debit VAT 85, debit revenue 500
    await insertLedgerRecord(client, CHARGES.debit2, {
      invoiceDate: '2019-09-15',
      debit: [
        { entity: 'vat', local: 85 },
        { entity: 'revenue', local: 500 },
      ],
      credit: [{ entity: 'israeliCustomer', local: 585 }],
    });
    // A reclass between the two revenue sort codes: revenue on both sides, no revenue at all
    await insertLedgerRecord(client, CHARGES.reclass, {
      invoiceDate: '2019-10-01',
      debit: [{ entity: 'otherRevenue', local: 700 }],
      credit: [{ entity: 'revenue', local: 700 }],
    });
    // Bank opposite the revenue, so the charge names the customer: its transaction is with the
    // owner itself (never a customer) and its document with the US customer
    await client.query(
      `INSERT INTO ${qualifyTable('documents')} (type, owner_id, charge_id, debtor_id, creditor_id)
       VALUES ('INVOICE', $1, $2, $3, $1)`,
      [ADMIN_ID, CHARGES.ownerAndCustomer, id('usCustomer')],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_accounts')} (id, account_number, type, owner, owner_id)
       VALUES ($1, 'annual-revenue-test-account', 'BANK_ACCOUNT', $2, $2)`,
      [id('transaction-account'), ADMIN_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('transactions_raw_list')} (id, etherscan_id) VALUES ($1, $2)`,
      [id('transaction-source'), id('transaction-etherscan')],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('transactions')}
         (owner_id, charge_id, account_id, source_id, currency, event_date, amount, current_balance,
          business_id, source_reference, source_origin, origin_key)
       VALUES ($1, $2, $3, $4, 'ILS', '2019-11-01', 900, 0, $1, 'annual-revenue-test', 'test', 'annual-revenue-test-origin')`,
      [ADMIN_ID, CHARGES.ownerAndCustomer, id('transaction-account'), id('transaction-source')],
    );
    // The owner itself opposite the revenue is no customer either: the charge names it
    await client.query(
      `INSERT INTO ${qualifyTable('documents')} (type, owner_id, charge_id, debtor_id, creditor_id)
       VALUES ('INVOICE', $1, $2, $3, $1)`,
      [ADMIN_ID, CHARGES.ownerOpposite, id('usCustomer')],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, currency, invoice_date, value_date,
          debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
       VALUES ($1, $2, 'ILS', '2019-11-15', '2019-11-15', $1, 300, $3, 300)`,
      [ADMIN_ID, CHARGES.ownerOpposite, id('revenue')],
    );
    await insertLedgerRecord(client, CHARGES.ownerAndCustomer, {
      invoiceDate: '2019-11-01',
      debit: [{ entity: 'bank', local: 900 }],
      credit: [{ entity: 'revenue', local: 900 }],
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  await seedOtherOwner();
}

const revenueReport = (year: number) =>
  execute<AnnualRevenueResponse>(ANNUAL_REVENUE_QUERY, { year, adminBusinessId: ADMIN_ID }).then(
    data => data.annualRevenueReport,
  );

const reportTotal = (report: AnnualRevenueResponse['annualRevenueReport']) =>
  report.countries.reduce((sum, country) => sum + country.revenueLocal.raw, 0) +
  report.unattributedRevenueLocal.raw;

const profitAndLossRevenue = (year: number) =>
  execute<ProfitAndLossResponse>(PROFIT_AND_LOSS_QUERY, { year }).then(
    data => data.profitAndLossReport.report.revenue.amount.raw,
  );

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();

  const { application, transformedSchema } = await createGraphQLApp(env, db.getPool());
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({
      env,
      pool: db.getPool(),
      rawAuth: { authType: 'devBypass', token: USER_ID },
    }),
  });
});

beforeEach(seedFixture);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOtherOwner();
  await removeFixture();
  await withAdminClient(client =>
    client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER_ID]),
  );
});

describe('annual revenue report', () => {
  it('excludes VAT: revenue is taken from the income side, not the customer side', async () => {
    const report = await revenueReport(YEAR);

    const israel = report.countries.find(country => country.code === 'ISR');
    // 10,000 invoiced - 1,000 credited + 2,000 other revenue + 1,000 on the second credit side
    // - 500 on the second debit side. The 11,700 on the customer side of the invoice would have
    // included 1,700 of VAT.
    expect(israel?.revenueLocal.raw).toBe(11_500);
    expect(israel?.clients).toHaveLength(1);
    expect(israel?.clients[0].records.map(record => record.revenueLocal.raw).sort()).toEqual(
      [-1000, 2000, 10_000, 1000, -500].sort(),
    );
  });

  it('groups foreign customers by country, cross-year revenue included once, in its own year', async () => {
    const report = await revenueReport(YEAR);

    const usa = report.countries.find(country => country.code === 'USA');
    // 3,600 invoice + 4,000 cross-year revenue + 900 bank-opposite + 300 owner-opposite revenue,
    // the last three with their customer found through the charge
    expect(usa?.revenueLocal.raw).toBe(8800);
    expect(usa?.clients[0].records.map(record => record.chargeId).sort()).toEqual(
      [CHARGES.us, CHARGES.crossYear, CHARGES.ownerAndCustomer, CHARGES.ownerOpposite].sort(),
    );

    // the default foreign (USD) amount of a USD invoice is its original amount
    const usdInvoice = usa?.clients[0].records.find(record => record.chargeId === CHARGES.us);
    expect(usdInvoice?.revenueDefaultForeign.raw).toBe(1000);

    // paying the cross-year invoice in 2020 moves no revenue into 2020
    const next = await revenueReport(YEAR + 1);
    const nextChargeIds = next.countries.flatMap(country =>
      country.clients.flatMap(client => client.records.map(record => record.chargeId)),
    );
    expect(nextChargeIds).not.toContain(CHARGES.crossYear);
  });

  it('attributes a bank-opposite record to the charge customer, ignoring the owner as a candidate', async () => {
    const report = await revenueReport(YEAR);

    expect(report.unattributedRecords.map(record => record.chargeId)).not.toContain(
      CHARGES.ownerAndCustomer,
    );
  });

  it('returns revenue with no customer as unattributed instead of dropping it', async () => {
    const report = await revenueReport(YEAR);

    expect(report.unattributedRevenueLocal.raw).toBe(500);
    // the net-zero reclass is no revenue, so it is not listed as an unattributed zero
    expect(report.unattributedRecords).toEqual([
      { chargeId: CHARGES.unattributed, revenueLocal: { raw: 500 } },
    ]);
  });

  it("leaves out another owner's revenue in the same year", async () => {
    const report = await revenueReport(YEAR);

    const chargeIds = [
      ...report.countries.flatMap(country =>
        country.clients.flatMap(client => client.records.map(record => record.chargeId)),
      ),
      ...report.unattributedRecords.map(record => record.chargeId),
    ];
    expect(chargeIds).not.toContain(OTHER_OWNER_CHARGE_ID);
  });

  it('totals the fixture exactly and reconciles with the P&L revenue of the year', async () => {
    const [report, profitAndLoss] = await Promise.all([
      revenueReport(YEAR),
      profitAndLossRevenue(YEAR),
    ]);

    // 10,000 - 1,000 + 2,000 + 3,600 + 4,000 + 500 + 1,000 - 500 + 900 + 300 (the reclass nets to 0
    // and the other owner's 5,000 is not this owner's)
    expect(reportTotal(report)).toBe(20_800);
    expect(profitAndLoss).toBe(20_800);
  });
});
