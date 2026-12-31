import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { PriceIndexesProvider } from '../modules/price-indexes/providers/price-indexes.provider.js';
import { Report1323Provider } from '../modules/report-1323/providers/report-1323.provider.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Form 1323 through the real application: from the ledger and the bank's executions in the database
 * to the form, codes 290 and 299 of form 1214, the typed values, the ledger lock, finalizing, and
 * the row-level security of the two tables. The company and all the figures are made up.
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
                throw new Error(`${String(key)} is stubbed in the form 1323 test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = makeUUID('business', 'report-1323-owner');
const USER_ID = makeUUID('user', 'report-1323-user');
const EMPLOYEE_ID = makeUUID('user', 'report-1323-employee');
const OUTSIDER_BUSINESS_ID = makeUUID('business', 'report-1323-outsider-business');
const OUTSIDER_ID = makeUUID('user', 'report-1323-outsider');
const BUSINESS_IDS = [OWNER_ID, OUTSIDER_BUSINESS_ID];
const USER_IDS = [USER_ID, EMPLOYEE_ID, OUTSIDER_ID];
const TABLES = ['report_1323_finals', 'report_1323_profiles'];

const YEAR = 2025;

const FOREIGN = { security: '7000003', isin: 'US0000000002', country: 'US' };
const DIVIDEND_INCOME_ID = makeUUID('tax-category', 'report-1323-dividend-income');
const DIVIDEND_TAX_ID = makeUUID('tax-category', 'report-1323-dividend-tax');
const CHARGE_ID = makeUUID('charge', 'report-1323-dividend-charge');
/** Sort codes of their own: income taxed at the regular rate, and the tax withheld from it */
const INCOME_SORT_CODE = 9391;
const TAX_SORT_CODE = 9392;

const FIELDS = /* GraphQL */ `
  id
  year
  status
  finalizedAt
  finalizeReason
  differsFromFinal
  companyName
  taxRate
  hasContent
  otherIncomeDescription
  refundDeclared
  amounts { id field amount typed carried countries { country cellId amount typed } }
  foreignTaxCredit {
    kind income incomeCounted taxOnForm taxCounted israeliTax otherTax taxInBooks carriedTax typedTax credited unused
  }
  checks { key status message details }
  changedCells { cellId value }
  unusedCells
`;
const QUERY = /* GraphQL */ `
  query Report1323Test($ownerId: UUID, $year: Int!, $version: Report1323Version) {
    report1323(ownerId: $ownerId, year: $year, version: $version) { ${FIELDS} }
  }
`;
const UPDATE = /* GraphQL */ `
  mutation Report1323UpdateTest($ownerId: UUID, $year: Int!, $input: UpdateReport1323Input!) {
    updateReport1323(ownerId: $ownerId, year: $year, input: $input) { ${FIELDS} }
  }
`;
const FINALIZE = /* GraphQL */ `
  mutation Report1323FinalizeTest($year: Int!, $reason: String) {
    finalizeReport1323(year: $year, reason: $reason) { ${FIELDS} }
  }
`;
const FORM_1214 = /* GraphQL */ `
  query Report1323Form1214Test($year: Int!) {
    report1214(year: $year) { amounts { code amount source } validation { warnings { ruleId code message } } }
  }
`;

type Amount = {
  field: string;
  amount: number | null;
  typed: boolean;
  carried: number | null;
  countries: { country: string | null; cellId: string; amount: number; typed: boolean }[];
};
type Report = {
  status: 'DRAFT' | 'FINAL';
  finalizedAt: string | null;
  finalizeReason: string | null;
  differsFromFinal: boolean | null;
  amounts: Amount[];
  foreignTaxCredit: Record<string, number | string>[] | null;
  changedCells: { cellId: string; value: string }[];
  checks: { key: string; status: string; message: string; details: string[] }[];
};
type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};
type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
let yoga: Yoga;
let employeeYoga: Yoga;
let outsiderYoga: Yoga;

async function executeRaw<T>(query: string, variables: Record<string, unknown>, app: Yoga = yoga) {
  const response = await app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function execute<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const json = await executeRaw<T>(query, variables);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

async function refusal(query: string, variables: Record<string, unknown>, app: Yoga = yoga) {
  const json = await executeRaw(query, variables, app);
  expect(json.errors?.length).toBeGreaterThan(0);
  return json.errors![0].message;
}

const read = (version: 'DRAFT' | 'FINAL' = 'DRAFT') =>
  execute<{ report1323: Report | null }>(QUERY, { year: YEAR, version }).then(
    data => data.report1323,
  );
const draft = async () => (await read())!;
const update = (input: Record<string, unknown>) =>
  execute<{ updateReport1323: Report }>(UPDATE, { year: YEAR, input }).then(
    data => data.updateReport1323,
  );
const typed = (values: Record<string, string | null>) =>
  update({ cells: Object.entries(values).map(([cellId, value]) => ({ cellId, value })) });
/** What the form needs before it can be finalized: the refund answer, and the dividend's country */
const FILE_READY = {
  'answer:refundDeclared': 'false',
  'country:426:UNKNOWN': '0',
  'country:426:US': '750',
};
const finalize = (reason?: string) =>
  execute<{ finalizeReport1323: Report }>(FINALIZE, { year: YEAR, reason }).then(
    data => data.finalizeReport1323,
  );

const amountOf = (report: Report, field: string) => {
  const amount = report.amounts.find(candidate => candidate.field === field);
  expect(amount, `field ${field}`).toBeDefined();
  return amount!;
};
const checkOf = (report: Report, key: string) => report.checks.find(check => check.key === key);

async function withClient<T>(
  fn: (client: PoolClient) => Promise<T>,
  businessId: string = OWNER_ID,
): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [businessId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const setLedgerLock = (date: string | null) =>
  withClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $2 WHERE id = $1`, [
      OWNER_ID,
      date,
    ]),
  );

/** Books another foreign tax beside the income of the seeded charge, which has 250 */
const setTax = (amount: number) =>
  withClient(client =>
    client.query(
      `UPDATE ${qualifyTable('ledger_records')}
       SET debit_local_amount2 = $2, debit_local_amount1 = 1000 - $2::numeric
       WHERE charge_id = $1`,
      [CHARGE_ID, amount],
    ),
  );

async function removeForm() {
  await withClient(async client => {
    for (const table of TABLES) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [
        BUSINESS_IDS,
      ]);
    }
    await client.query(`DELETE FROM ${qualifyTable('audit_logs')} WHERE business_id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
  });
}

async function removeBusinesses() {
  await removeForm();
  await withClient(async client => {
    await client.query(`UPDATE ${qualifyTable('businesses_admin')} SET securities_context = '{}' WHERE id = $1`, [OWNER_ID]);
    for (const table of ['ledger_records', 'charges', 'poalim_securities_transactions', 'corporate_tax_variables']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [
        BUSINESS_IDS,
      ]);
    }
    await client.query(
      `DELETE FROM ${qualifyTable('business_users')} WHERE business_id = ANY($1) OR user_id = ANY($2)`,
      [BUSINESS_IDS, USER_IDS],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
    // the security and the tax categories, then the businesses themselves
    for (const table of ['tax_categories', 'businesses', 'financial_entities']) {
      await client.query(
        `DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1) AND id <> ALL($1)`,
        [BUSINESS_IDS],
      );
    }
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [BUSINESS_IDS],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      BUSINESS_IDS,
    ]);
  });
}

async function createBusiness(client: PoolClient, businessId: string, name: string) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [businessId, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number)
     VALUES ($1, 'ISR', $1, '514000009')`,
    [businessId],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [businessId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
    [businessId],
  );
  await copyAdminContext(client, SEEDED_ADMIN_ID, businessId, { ledger_lock: null });
}

/** The business ingestion creates for a security: a sale's purchases are looked up through it */
async function createSecurity(client: PoolClient, { security, isin, country }: typeof FOREIGN) {
  const id = makeUUID('business', `report-1323-security-${security}`);
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, 'Made-up security', 'business', $2)`,
    [id, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $2)`,
    [id, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_securities')} (id, owner_id, isin, issuer_country_code)
     VALUES ($1, $2, $3, $4)`,
    [id, OWNER_ID, isin, country],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('security_identifiers')}
       (owner_id, business_id, identifier_type, identifier_value)
     VALUES ($1, $2, 'POALIM_SECURITY_KEY', $3)`,
    [OWNER_ID, id, security],
  );
}

let occurrence = 0;
async function insertTrade(
  client: PoolClient,
  security: typeof FOREIGN,
  type: 'קניה' | 'מכירה',
  date: string,
  units: number,
  shekels: number,
  commission: number,
): Promise<string> {
  occurrence += 1;
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO ${qualifyTable('poalim_securities_transactions')} (
       owner_id, bank_number, branch_number, account_number, security, isin, symbol, eng_name,
       issuer_country_code, trade_date, value_date, trade_type, transaction_type, nv, trade_price,
       trade_gross_value_trade_currency, net_value_trade_currency, net_value_nis, trade_currency,
       settlement_currency, commissions_currency, trade_commission_value_nis,
       is_cancel_transaction, occurrence
     ) VALUES ($1, 12, 600, 100000, $2, $3, $2, 'Made-up security', $4, $5, $5, $6, $6, $7, $8,
               $9, $9, $9, 'שקל חדש', 'שקל חדש', 'שקל חדש', $10, 'לא', $11)
     RETURNING id`,
    [
      OWNER_ID,
      security.security,
      security.isin,
      security.country,
      date,
      type,
      units,
      shekels / units,
      shekels,
      commission,
      occurrence,
    ],
  );
  return rows[0].id;
}

/** A dividend of 1,000 shekels with tax of 250, whose execution the ledger record does not name */
async function insertDividend(client: PoolClient) {
  for (const [id, name, sortCode, treatment] of [
    [DIVIDEND_INCOME_ID, 'Made-up dividend income', INCOME_SORT_CODE, 'REGULAR_RATE_INCOME'],
    [DIVIDEND_TAX_ID, 'Made-up dividend tax', TAX_SORT_CODE, null],
  ]) {
    await client.query(
      `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id, tax_treatment)
       VALUES ($1, $2, $3, $4)`,
      [sortCode, name, OWNER_ID, treatment],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
       VALUES ($1, $2, 'tax_category', $3, $4)`,
      [id, name, OWNER_ID, sortCode],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
      [id, OWNER_ID],
    );
  }
  await client.query(
    `UPDATE ${qualifyTable('businesses_admin')} SET securities_context = $2 WHERE id = $1`,
    [
      OWNER_ID,
      JSON.stringify({
        taxCategories: {
          foreignDividendIncome: DIVIDEND_INCOME_ID,
          foreignDividendWithholdingTax: DIVIDEND_TAX_ID,
        },
      }),
    ],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type, user_description)
     VALUES ($1, $2, 'FOREIGN_SECURITIES', 'Made-up dividend')`,
    [CHARGE_ID, OWNER_ID],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, currency, invoice_date, value_date, description,
        debit_entity1, debit_local_amount1, debit_entity2, debit_local_amount2,
        credit_entity1, credit_local_amount1)
     VALUES ($1, $2, 'ILS', '2025-05-05', '2025-05-05', 'Made-up dividend', $1, 750, $3, 250, $4, 1000)`,
    [OWNER_ID, CHARGE_ID, DIVIDEND_TAX_ID, DIVIDEND_INCOME_ID],
  );
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await ensureRlsRole(db.getPool(), {
    grants: TABLES.map(table => ({ table, privileges: 'SELECT, INSERT, UPDATE, DELETE' })),
  });
  // the index table is shared by every suite, so the index is given here
  vi.spyOn(PriceIndexesProvider.prototype, 'linkAmount').mockImplementation(async amount => {
    const index = { period: '2025-01-01' };
    return {
      ratio: 1,
      linkedAmount: amount,
      fromIndex: index,
      toIndex: index,
    } as unknown as Awaited<ReturnType<PriceIndexesProvider['linkAmount']>>;
  });
  vi.spyOn(PriceIndexesProvider.prototype, 'getMissingKnownPeriod').mockResolvedValue(null);

  await removeBusinesses();
  await withClient(async client => {
    await createBusiness(client, OWNER_ID, 'Form Example Ltd');
    await createBusiness(client, OUTSIDER_BUSINESS_ID, 'Form Outsider Ltd');
    for (const [userId, businessId, role] of [
      [USER_ID, OWNER_ID, 'business_owner'],
      [EMPLOYEE_ID, OWNER_ID, 'employee'],
      [OUTSIDER_ID, OUTSIDER_BUSINESS_ID, 'business_owner'],
    ]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, $3)`,
        [userId, businessId, role],
      );
    }
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, '2000-01-01', 7.5, 23, $1)`,
      [OWNER_ID],
    );

    await insertDividend(client);
    await createSecurity(client, FOREIGN);
    await insertTrade(client, FOREIGN, 'קניה', '2024-05-01', 10, 5000, 0);
    await insertTrade(client, FOREIGN, 'מכירה', '2025-09-09', 10, 4000, 0);
    // shows that the bank's data goes past the end of the year
    await insertTrade(client, FOREIGN, 'קניה', '2026-01-05', 1, 12, 0);
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  const yogaFor = (userId: string) =>
    createYoga({
      maskedErrors: false,
      logging: false,
      plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
      context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: userId } }),
    });
  yoga = yogaFor(USER_ID);
  employeeYoga = yogaFor(EMPLOYEE_ID);
  outsiderYoga = yogaFor(OUTSIDER_ID);
});

beforeEach(async () => {
  await removeForm();
  await setLedgerLock(null);
});

afterAll(async () => {
  vi.restoreAllMocks();
  if (!db) {
    return;
  }
  await removeBusinesses();
  await dropRlsRole(db.getPool());
});

describe('the computed form', () => {
  it('states the dividend, the sale and the loss, with their countries', async () => {
    const report = await draft();
    expect(report).toMatchObject({
      status: 'DRAFT',
      companyName: 'Form Example Ltd',
      taxRate: 23,
      hasContent: true,
      refundDeclared: null,
      differsFromFinal: null,
    });
    // after the tax, with no country: nothing ties the ledger record to an execution
    expect(amountOf(report, '426')).toMatchObject({
      amount: 750,
      countries: [{ country: null, cellId: 'country:426:UNKNOWN', amount: 750 }],
    });
    expect(amountOf(report, '404').amount).toBe(250);
    expect(amountOf(report, '439')).toMatchObject({
      amount: 4000,
      countries: [{ country: 'US', amount: 4000 }],
    });
    expect(amountOf(report, '425').amount).toBe(1000);
    expect(amountOf(report, 'totalIncome').amount).toBe(750);
    expect(amountOf(report, 'totalLoss').amount).toBe(1000);
    expect(amountOf(report, '420').amount).toBeNull();
  });

  it('is compared with the tax computation of the year', async () => {
    const report = await draft();
    expect(report.foreignTaxCredit?.[0]).toMatchObject({
      kind: 'DIVIDEND',
      income: 1000,
      incomeCounted: 1000,
      taxOnForm: 250,
      taxCounted: 250,
      israeliTax: 0,
      // no more than 23% of the dividend
      credited: 230,
      unused: 20,
    });
    expect(checkOf(report, 'foreign-tax-credit')?.status).toBe('PASS');
    expect(checkOf(report, 'unused-credit')?.status).toBe('INFO');
    expect(checkOf(report, 'country-known')?.status).toBe('FAIL');
    // the tax was taken as foreign, and the semi-annual report says why
    expect(checkOf(report, 'income-read')?.status).toBe('FAIL');
  });

  it('gives form 1214 its codes 290 and 299, typed values included', async () => {
    const codes = async () => {
      const { report1214 } = await execute<{
        report1214: {
          amounts: { code: string; amount: number; source: string }[];
          validation: { warnings: { code: string | null; message: string }[] };
        };
      }>(FORM_1214, { year: YEAR });
      const amounts = report1214.amounts.filter(({ code }) => ['290', '299'].includes(code));
      // no such amount without a word that it is not confirmed
      for (const { code, amount } of amounts) {
        expect(report1214.validation.warnings).toContainEqual({
          ruleId: 'accounter.amounts.foreignIncomeUnconfirmed',
          code,
          message: expect.stringContaining(`Code ${code} is filled with ${amount} from form 1323`),
        });
      }
      return amounts;
    };
    expect(await codes()).toMatchObject([
      { code: '290', amount: 750, source: 'COMPUTED' },
      { code: '299', amount: 1000, source: 'COMPUTED' },
    ]);
    await typed({ 'country:420:FR': '100', 'carried:425': '5' });
    expect(await codes()).toMatchObject([{ amount: 850 }, { amount: 1005 }]);
  });

  it('is closed to employees and to other businesses', async () => {
    const variables = { year: YEAR, ownerId: OWNER_ID };
    await refusal(QUERY, variables, employeeYoga);
    await refusal(QUERY, variables, outsiderYoga);
    await refusal(UPDATE, { ...variables, input: { cells: [] } }, employeeYoga);
    await refusal(UPDATE, { ...variables, input: { cells: [] } }, outsiderYoga);
    await refusal(FINALIZE, { year: YEAR, reason: 'test' }, employeeYoga);
  });

  it('refuses a year the form is not kept for', async () => {
    expect(await refusal(QUERY, { year: 1999 })).toContain('Invalid year 1999');
  });
});

describe('typed values', () => {
  it('move the dividend to its country, and go back when they are cleared', async () => {
    const before = await draft();
    const after = await typed({ 'country:426:UNKNOWN': '0', 'country:426:US': '750' });
    expect(amountOf(after, '426')).toMatchObject({ amount: 750, typed: true });
    expect(checkOf(after, 'country-known')?.status).toBe('PASS');
    expect(after.changedCells).toEqual([]);

    await typed({ 'country:426:UNKNOWN': null, 'country:426:US': null });
    expect(await draft()).toEqual(before);
  });

  it('are both kept when they are saved at the same time', async () => {
    await Promise.all([typed({ 'amount:494': '10' }), typed({ 'amount:486': '20' })]);
    const report = await draft();
    expect(amountOf(report, '494').amount).toBe(10);
    expect(amountOf(report, '486').amount).toBe(20);
  });

  it('are flagged once the ledger under them changes', async () => {
    expect((await typed({ 'amount:404': '240' })).changedCells).toEqual([]);
    await setTax(150);
    try {
      const after = await draft();
      expect(amountOf(after, '404').amount).toBe(240);
      expect(after.changedCells).toEqual([{ cellId: 'amount:404', value: '240' }]);
      expect(checkOf(after, 'changed-values')!.details).toEqual([
        'Field 404: the amount was typed as 240 over 250, and now comes to 150',
      ]);
      expect((await typed({ 'amount:404': '240' })).changedCells).toEqual([]);
    } finally {
      await setTax(250);
    }
  });

  it('are refused for a cell the form does not have, and for what is not an amount', async () => {
    const change = (cellId: string, value: string) => ({
      year: YEAR,
      input: { cells: [{ cellId, value }] },
    });
    expect(await refusal(UPDATE, change('amount:426', '1'))).toContain('no cell "amount:426"');
    expect(await refusal(UPDATE, change('amount:494', '-1'))).toContain('is not an amount');
  });

  it('are taken in a year whose ledger is locked', async () => {
    await setLedgerLock('2025-12-31');
    expect(amountOf(await typed({ 'amount:494': '10' }), '494').amount).toBe(10);
    expect(amountOf(await typed({ 'amount:494': null }), '494').amount).toBeNull();
  });
});

describe('finalizing', () => {
  it('gives form 1214 the final copy, for its codes and its file, and not what changed since', async () => {
    const form1214 = async () => {
      const { report1214 } = await execute<{
        report1214: {
          amounts: { code: string; amount: number }[];
          validation: { warnings: { ruleId: string }[] };
        };
      }>(FORM_1214, { year: YEAR });
      return {
        income: report1214.amounts.find(({ code }) => code === '290')?.amount,
        rules: report1214.validation.warnings
          .filter(({ ruleId }) => ruleId.startsWith('accounter.foreignAppendix.'))
          .map(({ ruleId }) => ruleId.split('.').at(-1)),
      };
    };
    const before = await form1214();
    expect(before.rules).toContain('refundUnanswered');
    await typed({ ...FILE_READY, 'country:420:FR': '100' });
    await finalize('The accountant looked at the form');
    const final = await form1214();
    expect(final.income).toBe(before.income! + 100);
    expect(final.rules).not.toContain('notFinal');
    // the form as computed now moves with the books; here it is without the typed values
    const getCells = vi.spyOn(Report1323Provider.prototype, 'getCells').mockResolvedValue({});
    try {
      expect((await draft()).differsFromFinal).toBe(true);
      expect(await form1214()).toEqual(final);
    } finally {
      getCells.mockRestore();
    }
  });

  it('is refused, whatever the reason, while the file of form 1214 cannot take the form', async () => {
    const message = await refusal(FINALIZE, { year: YEAR, reason: 'As it is' });
    expect(message).toContain('does not say whether the company received a refund of foreign tax');
    expect(message).toContain('the country of an income in field 426 is not known');
    expect(await read('FINAL')).toBeNull();
    await typed(FILE_READY);
    expect(await finalize('The accountant looked at the form')).toMatchObject({ status: 'FINAL' });
  });

  it('needs a reason when a check fails, stores one copy, and logs who finalized what', async () => {
    expect(await read('FINAL')).toBeNull();
    await typed(FILE_READY);
    expect(await refusal(FINALIZE, { year: YEAR })).toContain('income-read');

    await setLedgerLock('2025-12-31');
    const final = await finalize('The accountant looked at the form');
    expect(final).toMatchObject({
      status: 'FINAL',
      finalizeReason: 'The accountant looked at the form',
      differsFromFinal: null,
    });
    expect(await draft()).toMatchObject({ status: 'DRAFT', differsFromFinal: false });

    const cells = [{ cellId: 'amount:494', value: '10' }];
    expect(await refusal(UPDATE, { year: YEAR, input: { cells } })).toContain(
      "is final, so its values can't be changed",
    );
    expect(await refusal(FINALIZE, { year: YEAR, reason: 'Again' })).toContain(
      "is already final, and can't be finalized again",
    );
    // the books can still move; the final copy does not
    await setTax(150);
    try {
      expect((await draft()).differsFromFinal).toBe(true);
      expect(await read('FINAL')).toEqual(final);
    } finally {
      await setTax(250);
    }

    const { rows: logs } = await withClient(client =>
      client.query<{ action: string }>(
        `SELECT action FROM ${qualifyTable('audit_logs')}
         WHERE business_id = $1 ORDER BY created_at`,
        [OWNER_ID],
      ),
    );
    expect(logs.map(log => log.action)).toEqual(['REPORT_1323_FINALIZED']);
  });

  it('is refused when someone finalized the year after it was first looked at', async () => {
    await typed(FILE_READY);
    await finalize('The first one');
    const getFinal = vi.spyOn(Report1323Provider.prototype, 'getFinal');
    // what the second one saw before the first was stored
    getFinal.mockResolvedValueOnce(undefined);
    try {
      expect(await refusal(FINALIZE, { year: YEAR, reason: 'The second one' })).toContain(
        'changed or finalized by someone else meanwhile',
      );
    } finally {
      getFinal.mockRestore();
    }
    expect((await read('FINAL'))!.finalizeReason).toBe('The first one');
  });

  it('is refused for a year with nothing on it', async () => {
    expect(await refusal(FINALIZE, { year: 2024, reason: 'Nothing there' })).toContain(
      'there is nothing to finalize',
    );
  });
});

describe('row-level security', () => {
  it('hides the form of a business from another one, and refuses its writes', async () => {
    await typed({ ...FILE_READY, 'amount:494': '7' });
    await finalize('Only the storage matters here');

    const countAs = (businessId: string, table: string) =>
      withClient(
        client =>
          runAsRlsRole(client, async () => {
            const { rows } = await client.query<{ count: number }>(
              `SELECT count(*)::int AS count FROM ${qualifyTable(table)}`,
            );
            return rows[0].count;
          }),
        businessId,
      );
    for (const table of TABLES) {
      expect(await countAs(OWNER_ID, table)).toBe(1);
      expect(await countAs(OUTSIDER_BUSINESS_ID, table)).toBe(0);
    }
    await expect(
      withClient(
        client =>
          runAsRlsRole(client, () =>
            client.query(
              `INSERT INTO ${qualifyTable('report_1323_profiles')} (owner_id, year) VALUES ($1, 2024)`,
              [OWNER_ID],
            ),
          ),
        OUTSIDER_BUSINESS_ID,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
