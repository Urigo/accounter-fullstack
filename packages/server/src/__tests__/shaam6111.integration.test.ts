import { createHash } from 'node:crypto';
import { createYoga } from 'graphql-yoga';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findOfficial6111Mismatches,
  loadTemplate,
  OFFICIAL_6111_TEMPLATES_DIRECTORY,
  official6111Template,
} from '@accounter/shaam6111-generator/official-form';
import { readText } from '@accounter/tax-form-pdf/read-back';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { TestDatabase } from './helpers/db-setup.js';
import { qualifyTable } from './helpers/test-db-config.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';

/**
 * SHAAM 6111 end to end: ledger records → `shaam6111` query → validation and the file to upload,
 * through the real application (`createGraphQLApp`) with a dev-bypass identity.
 *
 * The books: a company incorporated in 2024 with share capital and a first sale, then a 2025
 * with a sale, salaries, non-deductible gifts and the year's tax expense. The bank account has no
 * IRS code of its own, so its sort code's default IRS code must be used.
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
                throw new Error(`${String(key)} is stubbed in the 6111 test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'shaam6111-user');
const CHARGE_ID = makeUUID('charge', 'shaam6111-charge');
/** A valid company number (51…) and withholding file number (9…), check digits included */
const COMPANY_NUMBER = '516123452';
const WITHHOLDING_FILE_NUMBER = '937000008';
/** The header's business description comes from the year's form 1214 profile */
const BUSINESS_DESCRIPTION = 'פיתוח תוכנה לבדיקות';
/** The company's registered name, in Hebrew, as the year's form 1214 profile overrides it */
const REGISTERED_NAME = 'דוגמה לבדיקות בע"מ';
const BUSINESS_ADDRESS = 'רחוב הדוגמה 1, תל אביב';
const BOOKS_ADDRESS = 'רחוב הדוגמה 2, חיפה';
/** Who prepared the return, as the year's form 1214 profile names them */
const PREPARER = { name: 'דנה דוגמה', profession: 'רואת חשבון', licensedDealerNumber: '123456782' };
/** The industry code (מספר ענף) set on the admin business */
const INDUSTRY_CODE = '6201';

const entityId = (name: string) => makeUUID('tax-category', `shaam6111-${name}`);
const ENTITIES = {
  bank: { sortCode: 9101, irsCode: null }, // falls back to the sort code's default (7110)
  customers: { sortCode: 9102, irsCode: 7310 },
  payables: { sortCode: 9103, irsCode: 9420 },
  equity: { sortCode: 9104, irsCode: 9910 },
  revenue: { sortCode: 810, irsCode: 1040 },
  salaries: { sortCode: 940, irsCode: 3511 },
  taxes: { sortCode: 9105, irsCode: 5610 },
  unmapped: { sortCode: 9106, irsCode: null },
} as const;
type EntityName = keyof typeof ENTITIES | 'gifts';

/** The revenue and G&A sort codes, which the tax report reads by number */
const SHARED_SORT_CODES = [810, 940];

/** This suite's own sort codes, and the shared ones */
const SORT_CODES: Array<{ key: number; name: string; defaultIrsCode: number | null }> = [
  { key: 9101, name: '6111 test banks', defaultIrsCode: 7110 },
  { key: 9102, name: '6111 test customers', defaultIrsCode: null },
  { key: 9103, name: '6111 test payables', defaultIrsCode: null },
  { key: 9104, name: '6111 test equity', defaultIrsCode: null },
  { key: 9105, name: '6111 test taxes', defaultIrsCode: null },
  { key: 9106, name: '6111 test unmapped', defaultIrsCode: null },
  { key: 810, name: 'Revenue', defaultIrsCode: null },
  { key: 940, name: 'General and administrative', defaultIrsCode: null },
];

const SHAAM_6111_QUERY = /* GraphQL */ `
  query Shaam6111Integration($year: Int!, $businessId: UUID) {
    shaam6111(year: $year, businessId: $businessId) {
      year
      companyName
      data {
        individualOrCompany
        header {
          taxYear
          withholdingTaxFileNumber
          businessDescription
          industryCode
          businessType
          auditOpinionType
          ifrsReportingOption
          isPartnership
          profitLossEntryCount
          taxAdjustmentEntryCount
          balanceSheetEntryCount
        }
        profitAndLoss {
          code
          amount
        }
        taxAdjustment {
          code
          amount
        }
        balanceSheet {
          code
          amount
        }
      }
      validation {
        isValid
        issues {
          severity
          message
          path
        }
      }
    }
  }
`;

const SHAAM_6111_FILE_QUERY = /* GraphQL */ `
  query Shaam6111IntegrationFile($year: Int!, $businessId: UUID) {
    shaam6111(year: $year, businessId: $businessId) {
      file {
        fileName
        reportContent
        encodedContent
      }
    }
  }
`;

const TAX_REPORT_QUERY = /* GraphQL */ `
  query Shaam6111IntegrationTaxReport($year: Int!) {
    taxReport(reportYear: $year, referenceYears: []) {
      report {
        taxableIncome {
          raw
        }
      }
    }
  }
`;

type Entry = { code: number; amount: number };
type Shaam6111Response = {
  shaam6111: {
    year: number;
    companyName: string;
    data: {
      individualOrCompany: string;
      header: {
        taxYear: string;
        withholdingTaxFileNumber: string | null;
        profitLossEntryCount: number;
        taxAdjustmentEntryCount: number;
        balanceSheetEntryCount: number;
        businessDescription: string | null;
        industryCode: string;
        businessType: string | null;
        auditOpinionType: string | null;
        ifrsReportingOption: string;
        isPartnership: boolean;
      };
      profitAndLoss: Entry[];
      taxAdjustment: Entry[];
      balanceSheet: Entry[];
    };
    validation: {
      isValid: boolean;
      issues: Array<{ severity: string; message: string; path: string | null }>;
    };
  };
};

type GraphQLResponse<T> = { data?: T; errors?: Array<{ message: string }> };

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
/** `businesses_admin.company_tax_id` before this suite set it (the row is shared, see below) */
let originalCompanyTaxId: string | null = null;
let createdCorporateTaxRow = false;
let originalVatNumber: string | null = null;
let giftsEntityId: string;
let originalGiftsCodes: { sort_code: number | null; irs_code: number | null } | null = null;

async function executeRaw<T>(query: string, variables: Record<string, unknown> = {}) {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function execute<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const json = await executeRaw<T>(query, variables);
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

/**
 * Whether an issue is only about entities of suites running in parallel. They keep books on the
 * same admin business, and the balance sheet covers everything up to year end, so their entities
 * without an IRS code are reported here too. Being left out of the report, they change no amount.
 */
const isAboutOtherSuites = ({ severity, path, message }: { severity: string; path: string | null; message: string }) =>
  severity === 'WARNING' && path === 'mapping' && !message.includes('6111 test');

const amountOf = (entries: Entry[], code: number) =>
  entries.find(entry => entry.code === code)?.amount;

function idOf(name: EntityName) {
  return name === 'gifts' ? giftsEntityId : entityId(name);
}

async function insertLedgerRecord(
  client: import('pg').PoolClient,
  date: string,
  debit: EntityName,
  credit: EntityName,
  amount: number,
) {
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, debit_entity1, debit_local_amount1, credit_entity1,
        credit_local_amount1, currency, invoice_date, value_date)
     VALUES ($1, $2, $3, $4, $5, $4, 'ILS', $6, $6)`,
    [ADMIN_ID, CHARGE_ID, idOf(debit), amount, idOf(credit), date],
  );
}

async function removeFixture() {
  await withAdminClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
      CHARGE_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [CHARGE_ID]);
    await client.query(
      `DELETE FROM ${qualifyTable('report_1214_profiles')} WHERE owner_id = $1 AND year = 2025`,
      [ADMIN_ID],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('shaam6111_settings')} WHERE owner_id = $1 AND year = 2025`,
      [ADMIN_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      Object.keys(ENTITIES).map(name => entityId(name)),
    ]);
    if (giftsEntityId && originalGiftsCodes) {
      await client.query(
        `UPDATE ${qualifyTable('financial_entities')} SET sort_code = $2, irs_code = $3 WHERE id = $1`,
        [giftsEntityId, originalGiftsCodes.sort_code, originalGiftsCodes.irs_code],
      );
    }
    // The shared ones stay: the admin business is shared with suites running in parallel, which
    // have entities on them too. Deleting them only when no entity uses them is not enough, as an
    // entity in another suite's open transaction cannot be seen and then fails the delete.
    await client.query(
      `DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = $1 AND key = ANY($2)`,
      [ADMIN_ID, SORT_CODES.map(({ key }) => key).filter(key => !SHARED_SORT_CODES.includes(key))],
    );
  });
}

async function seedFixture() {
  await removeFixture();
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [ADMIN_ID]);
    // The seeded admin's `businesses_admin` row is shared with other suites running in parallel,
    // which may create or delete it: ensure it before every test, and never delete it.
    // the 6111 header facts that live on the admin business (industry code, business type, methods)
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')}
         (id, owner_id, company_tax_id, industry_code, business_type, reporting_method,
          accounting_method, accounting_system)
       VALUES ($1, $1, $2, $3, 'SERVICE', 'ACCRUAL', 'DOUBLE_ENTRY', 'COMPUTERIZED')
       ON CONFLICT (id) DO UPDATE SET
         company_tax_id = EXCLUDED.company_tax_id,
         industry_code = EXCLUDED.industry_code,
         business_type = EXCLUDED.business_type,
         reporting_method = EXCLUDED.reporting_method,
         accounting_method = EXCLUDED.accounting_method,
         accounting_system = EXCLUDED.accounting_system`,
      [ADMIN_ID, WITHHOLDING_FILE_NUMBER, INDUSTRY_CODE],
    );
    // deleting the row cascades to `business_users`, so the dev-bypass user is re-linked too
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner') ON CONFLICT DO NOTHING`,
      [USER_ID, ADMIN_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
      [CHARGE_ID, ADMIN_ID, '6111 books'],
    );
    // 882 (accounting standards) and 876 (partnership) are answered in the year's 1214 profile
    await client.query(
      `INSERT INTO ${qualifyTable('report_1214_profiles')} (owner_id, year, company, declarations, preparer)
       VALUES ($1, 2025, $2, $3, $4)`,
      [
        ADMIN_ID,
        JSON.stringify({
          occupationDescription: BUSINESS_DESCRIPTION,
          registeredName: REGISTERED_NAME,
          businessAddress: BUSINESS_ADDRESS,
          booksAddress: BOOKS_ADDRESS,
        }),
        JSON.stringify({ appliesAccountingStandards: false, partnerInPartnership: false }),
        JSON.stringify(PREPARER),
      ],
    );
    // the audit opinion is the 6111's own, set every year
    await client.query(
      `INSERT INTO ${qualifyTable('shaam6111_settings')} (owner_id, year, header)
       VALUES ($1, 2025, $2)`,
      [ADMIN_ID, JSON.stringify({ auditOpinionType: 'UNQUALIFIED' })],
    );
    for (const { key, name, defaultIrsCode } of SORT_CODES) {
      await client.query(
        `INSERT INTO ${qualifyTable('sort_codes')} (key, name, default_irs_code, owner_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (key, owner_id) DO UPDATE SET default_irs_code = EXCLUDED.default_irs_code`,
        [key, name, defaultIrsCode, ADMIN_ID],
      );
    }
    for (const [name, { sortCode, irsCode }] of Object.entries(ENTITIES)) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code, irs_code)
         VALUES ($1, $2, 'tax_category', $3, $4, $5)`,
        [entityId(name), `6111 test ${name}`, ADMIN_ID, sortCode, irsCode],
      );
    }
    // The admin context's untaxable-gifts category feeds tax adjustment line 110
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET sort_code = 940, irs_code = 3625 WHERE id = $1`,
      [giftsEntityId],
    );

    await insertLedgerRecord(client, '2024-03-01', 'bank', 'equity', 100_000);
    await insertLedgerRecord(client, '2024-06-01', 'customers', 'revenue', 10_000);
    await insertLedgerRecord(client, '2025-02-01', 'customers', 'revenue', 100_000);
    await insertLedgerRecord(client, '2025-03-01', 'salaries', 'bank', 60_000);
    await insertLedgerRecord(client, '2025-04-01', 'gifts', 'bank', 2000);
    await insertLedgerRecord(client, '2025-12-31', 'taxes', 'payables', 9000);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();

  await withAdminClient(async client => {
    await client.query('BEGIN');
    try {
      const adminRow = await client.query<{ company_tax_id: string | null }>(
        `SELECT company_tax_id FROM ${qualifyTable('businesses_admin')} WHERE id = $1`,
        [ADMIN_ID],
      );
      originalCompanyTaxId = adminRow.rows[0]?.company_tax_id ?? null;
      // `business_users` references `businesses_admin`: make sure the shared row exists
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
      const business = await client.query<{ vat_number: string | null }>(
        `SELECT vat_number FROM ${qualifyTable('businesses')} WHERE id = $1`,
        [ADMIN_ID],
      );
      originalVatNumber = business.rows[0]?.vat_number ?? null;
      await client.query(`UPDATE ${qualifyTable('businesses')} SET vat_number = $2 WHERE id = $1`, [
        ADMIN_ID,
        COMPANY_NUMBER,
      ]);
      const corporateTax = await client.query(
        `INSERT INTO ${qualifyTable('corporate_tax_variables')}
           (corporate_id, date, tax_rate, original_tax_rate, owner_id)
         VALUES ($1, '2000-01-01', 23, 23, $1) ON CONFLICT DO NOTHING`,
        [ADMIN_ID],
      );
      createdCorporateTaxRow = corporateTax.rowCount === 1;
      const gifts = await client.query<{
        untaxable_gifts_tax_category_id: string;
        sort_code: number | null;
        irs_code: number | null;
      }>(
        `SELECT ba.untaxable_gifts_tax_category_id, fe.sort_code, fe.irs_code
         FROM ${qualifyTable('businesses_admin')} ba
         JOIN ${qualifyTable('financial_entities')} fe ON fe.id = ba.untaxable_gifts_tax_category_id
         WHERE ba.id = $1`,
        [ADMIN_ID],
      );
      giftsEntityId = gifts.rows[0].untaxable_gifts_tax_category_id;
      originalGiftsCodes = { sort_code: gifts.rows[0].sort_code, irs_code: gifts.rows[0].irs_code };
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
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

beforeEach(seedFixture);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeFixture();
  await withAdminClient(async client => {
    if (createdCorporateTaxRow) {
      await client.query(
        `DELETE FROM ${qualifyTable('corporate_tax_variables')} WHERE corporate_id = $1 AND date = '2000-01-01'`,
        [ADMIN_ID],
      );
    }
    await client.query(`UPDATE ${qualifyTable('businesses')} SET vat_number = $2 WHERE id = $1`, [
      ADMIN_ID,
      originalVatNumber,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      USER_ID,
    ]);
    // Restore the shared row's withholding file number and clear the 6111 header facts; the row
    // itself stays (see seedFixture)
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')}
       SET company_tax_id = $2, industry_code = NULL, business_type = NULL,
           reporting_method = NULL, accounting_method = NULL, accounting_system = NULL
       WHERE id = $1`,
      [ADMIN_ID, originalCompanyTaxId],
    );
  });
});

describe('SHAAM 6111 report', () => {
  it('builds a valid 2025 company report from the books', async () => {
    const { shaam6111 } = await execute<Shaam6111Response>(SHAAM_6111_QUERY, {
      year: 2025,
      businessId: ADMIN_ID,
    });
    const { data, validation } = shaam6111;

    // INFO only: the shared admin context may have no dividend category (585)
    expect(
      validation.issues.filter(issue => issue.severity !== 'INFO' && !isAboutOtherSuites(issue)),
    ).toEqual([]);
    expect(validation.isValid).toBe(true);
    // the registered name of the year's 1214 profile, as the statements and form 1214 print it
    expect(shaam6111.companyName).toBe(REGISTERED_NAME);
    expect(data.individualOrCompany).toBe('COMPANY');
    expect(data.header.taxYear).toBe('2025');
    expect(data.header.withholdingTaxFileNumber).toBe(WITHHOLDING_FILE_NUMBER);
    expect(data.header.businessDescription).toBe(BUSINESS_DESCRIPTION);
    // each header fact from its home: the admin business, the 1214 profile, the 6111 settings
    expect(data.header).toMatchObject({
      industryCode: INDUSTRY_CODE,
      businessType: 'SERVICE',
      auditOpinionType: 'UNQUALIFIED',
      ifrsReportingOption: 'NONE',
      isPartnership: false,
    });

    // P&L: only 2025
    expect(amountOf(data.profitAndLoss, 1040)).toBe(100_000);
    expect(amountOf(data.profitAndLoss, 3511)).toBe(60_000);
    expect(amountOf(data.profitAndLoss, 3625)).toBe(2000);
    expect(amountOf(data.profitAndLoss, 6666)).toBe(38_000);
    expect(amountOf(data.profitAndLoss, 5610)).toBe(9000);

    // Tax adjustment: gifts are added back with the other additions (190)
    expect(amountOf(data.taxAdjustment, 100)).toBe(38_000);
    expect(amountOf(data.taxAdjustment, 110)).toBe(0);
    expect(amountOf(data.taxAdjustment, 190)).toBe(2000);
    expect(amountOf(data.taxAdjustment, 370)).toBe(2000);
    expect(amountOf(data.taxAdjustment, 400)).toBe(40_000);
    expect(amountOf(data.taxAdjustment, 500)).toBe(40_000);
    expect(amountOf(data.taxAdjustment, 585) ?? 0).toBe(0);

    // Balance sheet: cumulative, with the bank on its sort code's default IRS code (7110)
    expect(amountOf(data.balanceSheet, 7110)).toBe(100_000 - 60_000 - 2000);
    expect(amountOf(data.balanceSheet, 7310)).toBe(110_000);
    expect(amountOf(data.balanceSheet, 9420)).toBe(9000);
    expect(amountOf(data.balanceSheet, 9910)).toBe(100_000);
    // retained earnings: 2024 profit + 2025 profit after tax
    expect(amountOf(data.balanceSheet, 9980)).toBe(10_000 + 38_000 - 9000);
    expect(amountOf(data.balanceSheet, 8888)).toBe(148_000);
    expect(amountOf(data.balanceSheet, 9999)).toBe(148_000);

    // Only non-zero lines and mandatory totals are counted for the file
    expect(data.header.balanceSheetEntryCount).toBeLessThan(150);
    expect(data.header.profitLossEntryCount).toBeLessThan(150);
  });

  it('matches the tax report: 500 equals the taxable income', async () => {
    const [{ shaam6111 }, { taxReport }] = await Promise.all([
      execute<Shaam6111Response>(SHAAM_6111_QUERY, { year: 2025, businessId: ADMIN_ID }),
      execute<{ taxReport: { report: { taxableIncome: { raw: number } } } }>(TAX_REPORT_QUERY, {
        year: 2025,
      }),
    ]);
    expect(amountOf(shaam6111.data.taxAdjustment, 500)).toBe(
      Math.round(taxReport.report.taxableIncome.raw),
    );
  });

  it('reports a loss year with no tax expense: the loss in 500 and in the retained earnings', async () => {
    // salaries of 150,000 against revenue of 100,000, and no tax entry, as the tax expense charge
    // of a loss year books none
    await withAdminClient(async client => {
      await client.query(
        `DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1 AND debit_entity1 = $2`,
        [CHARGE_ID, idOf('taxes')],
      );
      await insertLedgerRecord(client, '2025-06-01', 'salaries', 'bank', 90_000);
    });
    const [{ shaam6111 }, { taxReport }] = await Promise.all([
      execute<Shaam6111Response>(SHAAM_6111_QUERY, { year: 2025, businessId: ADMIN_ID }),
      execute<{ taxReport: { report: { taxableIncome: { raw: number } } } }>(TAX_REPORT_QUERY, {
        year: 2025,
      }),
    ]);
    const { data, validation } = shaam6111;

    expect(
      validation.issues.filter(issue => issue.severity !== 'INFO' && !isAboutOtherSuites(issue)),
    ).toEqual([]);
    expect(validation.isValid).toBe(true);

    const loss = 100_000 - 150_000 - 2000;
    expect(amountOf(data.profitAndLoss, 6666)).toBe(loss);
    expect(amountOf(data.profitAndLoss, 5600) ?? 0).toBe(0);
    expect(amountOf(data.profitAndLoss, 5610) ?? 0).toBe(0);
    // the gifts are added back
    expect(amountOf(data.taxAdjustment, 500)).toBe(loss + 2000);
    expect(Math.round(taxReport.report.taxableIncome.raw)).toBe(loss + 2000);
    // the profit of 2024 less the whole loss of 2025
    expect(amountOf(data.balanceSheet, 9980)).toBe(10_000 + loss);
    expect(amountOf(data.balanceSheet, 8888)).toBe(amountOf(data.balanceSheet, 9999));
  });

  // A manual amount on a tax-adjustment line changes 6111 lines 370, 400 and 500, while the tax
  // report (and the tax expense charge, which reads the same computation) keeps the taxable income
  // without it: the report is invalid and the file is refused until the two agree
  it('blocks the file when manual amounts move 500 away from the tax report', async () => {
    // 160 (increase in the net severance reserve): 5,000 added back by hand
    await withAdminClient(client =>
      client.query(
        `UPDATE ${qualifyTable('shaam6111_settings')}
         SET tax_adjustment_overrides = $2
         WHERE owner_id = $1 AND year = 2025`,
        [ADMIN_ID, JSON.stringify({ '160': 5000 })],
      ),
    );
    const [{ shaam6111 }, { taxReport }] = await Promise.all([
      execute<Shaam6111Response>(SHAAM_6111_QUERY, { year: 2025, businessId: ADMIN_ID }),
      execute<{ taxReport: { report: { taxableIncome: { raw: number } } } }>(TAX_REPORT_QUERY, {
        year: 2025,
      }),
    ]);
    expect(amountOf(shaam6111.data.taxAdjustment, 500)).toBe(45_000);
    // the tax report is computed without the manual amount
    expect(Math.round(taxReport.report.taxableIncome.raw)).toBe(40_000);
    expect(shaam6111.validation.isValid).toBe(false);
    expect(
      shaam6111.validation.issues
        .filter(issue => issue.severity === 'ERROR')
        .map(issue => issue.path),
    ).toEqual(['taxAdjustment.400', 'taxAdjustment.500']);

    const fileResponse = await executeRaw(SHAAM_6111_FILE_QUERY, {
      year: 2025,
      businessId: ADMIN_ID,
    });
    expect(fileResponse.errors?.[0]?.message).toMatch(/does not pass SHAAM validation/);
  });

  it('returns the file to upload: one framed record, Windows-1255 encoded', async () => {
    const { shaam6111 } = await execute<{
      shaam6111: { file: { fileName: string; reportContent: string; encodedContent: string } };
    }>(SHAAM_6111_FILE_QUERY, { year: 2025, businessId: ADMIN_ID });
    const { fileName, reportContent, encodedContent } = shaam6111.file;

    expect(fileName).toBe('DKASPI.DAT');
    expect(reportContent).toHaveLength(8612);
    const bytes = Buffer.from(encodedContent, 'base64');
    expect(bytes).toHaveLength(8612 + 3);
    expect([...bytes.subarray(-3)]).toEqual([0x0d, 0x0a, 0x1a]);
    expect(new TextDecoder('windows-1255').decode(bytes.subarray(0, 8612))).toBe(reportContent);
    expect(reportContent.slice(0, 9)).toBe(COMPANY_NUMBER);
    expect(reportContent.slice(9, 13)).toBe('2025');
  });

  it("fills in the tax authority's form, which shows the figures of the file", async () => {
    const { shaam6111 } = await execute<{
      shaam6111: {
        file: {
          id: string;
          fileName: string;
          encodedContent: string;
          contentHash: string;
          formForSignature: {
            fileName: string;
            encodedContent: string;
            pages: number;
            onContinuationSheet: string[];
          };
        };
      };
    }>(
      /* GraphQL */ `
        query Shaam6111IntegrationForm($year: Int!, $businessId: UUID) {
          shaam6111(year: $year, businessId: $businessId) {
            file {
              id
              fileName
              encodedContent
              contentHash
              formForSignature {
                fileName
                encodedContent
                pages
                onContinuationSheet
              }
            }
          }
        }
      `,
      { year: 2025, businessId: ADMIN_ID },
    );
    const { file } = shaam6111;
    const form = file.formForSignature;
    const bytes = new Uint8Array(Buffer.from(file.encodedContent, 'base64'));
    expect(file.contentHash).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(file.id).toContain(file.contentHash);
    expect(form).toMatchObject({ fileName: '6111_2025.pdf', pages: 10, onContinuationSheet: [] });

    // the printed text is read back from the PDF and compared with the bytes that are transmitted
    const expected = {
      file: bytes,
      fileName: file.fileName,
      fileId: file.contentHash.slice(0, 12),
      template: await loadTemplate(official6111Template(2025)!, OFFICIAL_6111_TEMPLATES_DIRECTORY),
      company: {
        registeredName: REGISTERED_NAME,
        businessAddress: BUSINESS_ADDRESS,
        booksAddress: BOOKS_ADDRESS,
      },
      preparer: PREPARER,
      creationDate: new Date(),
    };
    const pdf = new Uint8Array(Buffer.from(form.encodedContent, 'base64'));
    expect(await findOfficial6111Mismatches(pdfjs, expected, pdf)).toEqual([]);

    // and the amounts of the books above, as a reader sees them beside their codes
    const seen = await readText(pdfjs, pdf);
    const printedAt = (code: string) => {
      const label = seen.find(({ text, x }) => text.trim() === code && x > 320 && x < 360);
      return seen
        .filter(
          ({ page, baseline, x }) =>
            page === label?.page &&
            Math.abs(baseline - label.baseline) < 8 &&
            x > 170 &&
            x < label.x - 1,
        )
        .sort((a, b) => a.x - b.x)
        .map(({ text }) => text.trim())
        .join('');
    };
    expect(printedAt('1040')).toBe('100000');
    expect(printedAt('3511')).toBe('60000');
    expect(printedAt('6666')).toBe('38000');
    expect(printedAt('500')).toBe('40000');
    expect(printedAt('7310')).toBe('110000');
    expect(printedAt('9999')).toBe('148000');
  });

  it('has the file of a year without an official form, and says why there is no form', async () => {
    await withAdminClient(client =>
      client.query(
        `INSERT INTO ${qualifyTable('shaam6111_settings')} (owner_id, year, header) VALUES ($1, 2023, $2)`,
        [ADMIN_ID, JSON.stringify({ auditOpinionType: 'UNQUALIFIED' })],
      ),
    );
    try {
      const { data, errors } = await executeRaw<{
        shaam6111: { file: { encodedContent: string; formForSignature: unknown } | null };
      }>(
        /* GraphQL */ `
          query Shaam6111IntegrationNoForm($year: Int!, $businessId: UUID) {
            shaam6111(year: $year, businessId: $businessId) {
              file {
                encodedContent
                formForSignature {
                  fileName
                }
              }
            }
          }
        `,
        { year: 2023, businessId: ADMIN_ID },
      );
      expect(errors).toMatchObject([
        {
          message: expect.stringContaining('The official form 6111 of 2023 cannot be filled in yet'),
          extensions: { code: 'TAX_FORM_NOT_AVAILABLE' },
        },
      ]);
      expect(data?.shaam6111.file).toMatchObject({
        encodedContent: expect.stringMatching(/.+/),
        formForSignature: null,
      });
    } finally {
      await withAdminClient(client =>
        client.query(
          `DELETE FROM ${qualifyTable('shaam6111_settings')} WHERE owner_id = $1 AND year = 2023`,
          [ADMIN_ID],
        ),
      );
    }
  });

  it('flags entities without an IRS code and blocks the file', async () => {
    await withAdminClient(client =>
      insertLedgerRecord(client, '2025-05-01', 'unmapped', 'bank', 500),
    );

    const { shaam6111 } = await execute<Shaam6111Response>(SHAAM_6111_QUERY, {
      year: 2025,
      businessId: ADMIN_ID,
    });
    const { issues, isValid } = shaam6111.validation;
    expect(isValid).toBe(false);
    expect(
      issues.some(
        issue =>
          issue.severity === 'WARNING' &&
          issue.path === 'mapping' &&
          issue.message.includes('6111 test unmapped'),
      ),
    ).toBe(true);
    // the bank went down without a mapped counterpart: the balance sheet no longer balances
    expect(issues.some(issue => issue.severity === 'ERROR' && /8888/.test(issue.message))).toBe(
      true,
    );

    const fileResponse = await executeRaw(SHAAM_6111_FILE_QUERY, {
      year: 2025,
      businessId: ADMIN_ID,
    });
    expect(fileResponse.errors?.[0]?.message).toMatch(/does not pass SHAAM validation/);
  });
});
