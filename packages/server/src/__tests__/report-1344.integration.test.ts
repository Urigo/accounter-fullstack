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
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from './helpers/rls-role.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Form 1344 end to end: `report1344` and `updateReport1344` through the real application with
 * dev-bypass identities, on businesses of the suite's own. The books have a loss of 100,000
 * shekels in 2023 (a reversed revenue) and a profit of 40,000 in 2024.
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
                throw new Error(`${String(key)} is stubbed in the form 1344 test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = makeUUID('business', 'report-1344-owner');
const OTHER_OWNER_ID = makeUUID('business', 'report-1344-other-owner');
const OWNERS = [OWNER_ID, OTHER_OWNER_ID];
const USER_ID = makeUUID('user', 'report-1344-user');
const ACCOUNTANT_USER_ID = makeUUID('user', 'report-1344-accountant');
const EMPLOYEE_USER_ID = makeUUID('user', 'report-1344-employee');
const OTHER_USER_ID = makeUUID('user', 'report-1344-other-user');
const USERS = [USER_ID, ACCOUNTANT_USER_ID, EMPLOYEE_USER_ID, OTHER_USER_ID];

const LOSS_YEAR = 2023;
const PROFIT_YEAR = 2024;
const LOSS = 100_000;
const PROFIT = 40_000;

const id = (name: string) => makeUUID('report-1344-test', name);
const REVENUE_ENTITY = id('revenue');
const DEFERRED_TAX_ENTITY = id('deferred-tax-asset');
const DONATIONS_ENTITY = id('donations');
const CUSTOMER_ENTITY = id('customer');
const CHARGE = id('charge');

const REPORT_FIELDS = /* GraphQL */ `
  id
  year
  required
  companyName
  fileNumber
  otherLossDetails
  columns {
    column
    field1214
    opening {
      amount
      computedAmount
      suggestedAmount
      suggestedFrom
      source
    }
    currentYear {
      amount
      computedAmount
      source
    }
    total
    utilized {
      amount
      computedAmount
      source
    }
    carriedForward
  }
  issues {
    code
    severity
    column
  }
`;
const REPORT_QUERY = /* GraphQL */ `
  query Report1344Integration($ownerId: UUID, $year: Int!) {
    report1344(ownerId: $ownerId, year: $year) {
      ${REPORT_FIELDS}
    }
  }
`;
const UPDATE = /* GraphQL */ `
  mutation Report1344IntegrationUpdate($ownerId: UUID, $year: Int!, $input: Report1344Input!) {
    updateReport1344(ownerId: $ownerId, year: $year, input: $input) {
      ${REPORT_FIELDS}
    }
  }
`;
const INSERT_REGIME = /* GraphQL */ `
  mutation Report1344IntegrationRegime($input: TaxIncentiveRegimeInput!) {
    insertTaxIncentiveRegime(input: $input) {
      id
    }
  }
`;
const UPDATE_1214 = /* GraphQL */ `
  mutation Report1344Integration1214($year: Int!, $input: Report1214ProfileInput!) {
    updateReport1214Profile(year: $year, input: $input) {
      id
    }
  }
`;

const DECLARATIONS_1214 = /* GraphQL */ `
  query Report1344Integration1214Declarations($year: Int!) {
    report1214(year: $year) {
      id
      declarationDefaults {
        form1344Attached
      }
    }
  }
`;
const REPORT_1214_QUERY = /* GraphQL */ `
  query Report1344Integration1214Report($year: Int!) {
    report1214(year: $year) {
      id
      amounts {
        code
        amount
        source
        computedAmount
      }
      validation {
        warnings {
          ruleId
          code
          message
        }
      }
    }
  }
`;

type Cell = {
  amount: number | null;
  computedAmount: number | null;
  suggestedAmount?: number | null;
  suggestedFrom?: string | null;
  source: string;
};
type Report = {
  id: string;
  year: number;
  required: boolean;
  companyName: string | null;
  fileNumber: string | null;
  otherLossDetails: string | null;
  columns: Array<{
    column: string;
    field1214: string;
    opening: Cell;
    currentYear: Cell;
    total: number | null;
    utilized: Cell;
    carriedForward: number | null;
  }>;
  issues: Array<{ code: string; severity: string; column: string | null }>;
};
type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
let yoga: Yoga;
let accountantYoga: Yoga;
let employeeYoga: Yoga;
let otherYoga: Yoga;

async function executeRaw<T>(query: string, variables: Record<string, unknown>, app: Yoga) {
  const response = await app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as {
    data?: T | null;
    errors?: Array<{ message: string; extensions?: { code?: string } }>;
  };
}

async function execute<T>(query: string, variables: Record<string, unknown>, app: Yoga = yoga) {
  const json = await executeRaw<T>(query, variables, app);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const report = (year = LOSS_YEAR, app: Yoga = yoga) =>
  execute<{ report1344: Report }>(REPORT_QUERY, { year }, app).then(data => data.report1344);
const update = (input: Record<string, unknown>, year = LOSS_YEAR, app: Yoga = yoga) =>
  execute<{ updateReport1344: Report }>(UPDATE, { year, input }, app).then(
    data => data.updateReport1344,
  );
const errorCode = async (query: string, variables: Record<string, unknown>, app: Yoga) =>
  (await executeRaw(query, variables, app)).errors?.[0]?.extensions?.code;

const column = (result: Report, name: string) =>
  result.columns.find(candidate => candidate.column === name)!;
/** Rows 1 to 5 of a column */
const rows = (result: Report, name: string) => {
  const found = column(result, name);
  return [
    found.opening.amount,
    found.currentYear.amount,
    found.total,
    found.utilized.amount,
    found.carriedForward,
  ];
};
const codes = (result: Report) => result.issues.map(({ code }) => code);

/** A transaction as the owner's business, by the test's own database user */
async function withOwnerClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OWNER_ID]);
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

async function removeAnswers() {
  await withOwnerClient(async client => {
    for (const table of ['report_1344_profiles', 'report_1214_profiles', 'tax_incentive_regimes']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [OWNERS]);
    }
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')}
       SET deferred_tax_asset_tax_category_id = NULL, donations_tax_category_id = NULL,
           ledger_lock = NULL
       WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(
      `DELETE FROM ${qualifyTable('ledger_records')}
       WHERE charge_id = $1 AND debit_entity1 = ANY($2)`,
      [CHARGE, [DEFERRED_TAX_ENTITY, DONATIONS_ENTITY]],
    );
  });
}

async function removeAll() {
  await removeAnswers();
  const entities = [REVENUE_ENTITY, DEFERRED_TAX_ENTITY, CUSTOMER_ENTITY, DONATIONS_ENTITY];
  await withOwnerClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`, [
      CHARGE,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [CHARGE]);
    await client.query(
      `DELETE FROM ${qualifyTable('corporate_tax_variables')} WHERE owner_id = ANY($1)`,
      [OWNERS],
    );
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = ANY($1)`, [
      USERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [
      OWNERS,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE id = ANY($1)`, [
      [DEFERRED_TAX_ENTITY, DONATIONS_ENTITY],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      entities,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = ANY($1)`, [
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

async function insertLedger(client: PoolClient, date: string, debit: string, credit: string, amount: number) {
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, currency, invoice_date, value_date,
        debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
     VALUES ($1, $2, 'ILS', $3, $3, $4, $5, $6, $5)`,
    [OWNER_ID, CHARGE, date, debit, amount, credit],
  );
}

async function seed() {
  await withOwnerClient(async client => {
    for (const [businessId, name, vatNumber] of [
      [OWNER_ID, 'Form 1344 owner', '514000009'],
      [OTHER_OWNER_ID, 'Form 1344 other owner', null],
    ]) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'business', NULL)`,
        [businessId, name],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number)
         VALUES ($1, 'ISR', $1, $2)`,
        [businessId, vatNumber],
      );
      await client.query(
        `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
        [businessId],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
        [businessId],
      );
      await copyAdminContext(client, SEEDED_ADMIN_ID, businessId!);
    }
    for (const [userId, businessId, role] of [
      [USER_ID, OWNER_ID, 'business_owner'],
      [ACCOUNTANT_USER_ID, OWNER_ID, 'accountant'],
      [EMPLOYEE_USER_ID, OWNER_ID, 'employee'],
      [OTHER_USER_ID, OTHER_OWNER_ID, 'business_owner'],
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
       VALUES ($1, '2000-01-01', 23, 23, $1)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES (810, 'Revenue', $1), (940, 'General', $1)
       ON CONFLICT (key, owner_id) DO NOTHING`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code, irs_code)
       VALUES ($1, 'Form 1344 test revenue', 'tax_category', $4, 810, 1010),
              ($2, 'Form 1344 test deferred tax', 'tax_category', $4, NULL, NULL),
              ($3, 'Form 1344 test customer', 'tax_category', $4, NULL, NULL),
              ($5, 'Form 1344 test donations', 'tax_category', $4, 940, NULL)`,
      [REVENUE_ENTITY, DEFERRED_TAX_ENTITY, CUSTOMER_ENTITY, OWNER_ID, DONATIONS_ENTITY],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2), ($3, $2)`,
      [DEFERRED_TAX_ENTITY, OWNER_ID, DONATIONS_ENTITY],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
       VALUES ($1, $2, 'form 1344 test')`,
      [CHARGE, OWNER_ID],
    );
    await insertLedger(client, `${LOSS_YEAR}-04-10`, REVENUE_ENTITY, CUSTOMER_ENTITY, LOSS);
    await insertLedger(client, `${PROFIT_YEAR}-04-10`, CUSTOMER_ENTITY, REVENUE_ENTITY, PROFIT);
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await ensureRlsRole(db.getPool(), {
    grants: [{ table: 'report_1344_profiles', privileges: 'SELECT, INSERT, UPDATE, DELETE' }],
  });
  await removeAll();
  await seed();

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
  accountantYoga = yogaFor(ACCOUNTANT_USER_ID);
  employeeYoga = yogaFor(EMPLOYEE_USER_ID);
  otherYoga = yogaFor(OTHER_USER_ID);
});

beforeEach(removeAnswers);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeAll();
  await dropRlsRole(db.getPool());
});

describe('report1344', () => {
  it('fills the loss of the year from the tax report', async () => {
    const result = await report();
    expect(result).toMatchObject({
      id: `${OWNER_ID}:${LOSS_YEAR}`,
      year: LOSS_YEAR,
      required: true,
      companyName: 'Form 1344 owner',
      fileNumber: '514000009',
      issues: [{ code: 'OPENING_NOT_CONFIRMED', severity: 'WARNING', column: 'BUSINESS' }],
    });
    expect(result.columns).toHaveLength(7);
    expect(rows(result, 'BUSINESS')).toEqual([null, LOSS, LOSS, 0, LOSS]);
    expect(rows(result, 'TECHNOLOGY_ENTERPRISE')).toEqual([null, null, null, null, null]);
  });

  it('leaves donations out of the loss, as the tax report does', async () => {
    await withOwnerClient(client =>
      insertLedger(client, `${LOSS_YEAR}-05-10`, DONATIONS_ENTITY, CUSTOMER_ENTITY, 10_000),
    );
    // an expense like any other until the business says which category its donations are in
    expect(rows(await report(), 'BUSINESS')[1]).toBe(LOSS + 10_000);

    await withOwnerClient(client =>
      client.query(
        `UPDATE ${qualifyTable('businesses_admin')} SET donations_tax_category_id = $2 WHERE id = $1`,
        [OWNER_ID, DONATIONS_ENTITY],
      ),
    );
    expect(rows(await report(), 'BUSINESS')).toEqual([null, LOSS, LOSS, 0, LOSS]);
  });

  it('moves the loss to the technology column under a technology regime', async () => {
    await execute(INSERT_REGIME, {
      input: {
        regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
        isIndustrial: false,
        developmentArea: 'OTHER',
        fromYear: 2020,
        toYear: null,
        electionYear: null,
        form908FiledOn: null,
      },
    });
    const result = await report();
    expect(rows(result, 'TECHNOLOGY_ENTERPRISE')).toEqual([null, LOSS, LOSS, 0, LOSS]);
    expect(rows(result, 'BUSINESS')).toEqual([null, null, null, null, null]);
  });

  it('saves the cells it is given, keeps the others, and clears one with null', async () => {
    const saved = await update({
      cells: [
        { column: 'BUSINESS', row: 'OPENING', amount: 50_000.5 },
        { column: 'BUSINESS', row: 'CURRENT_YEAR', amount: 90_000 },
        { column: 'OTHER', row: 'OPENING', amount: 10 },
      ],
      otherLossDetails: ' Example merger loss ',
    });
    expect(rows(saved, 'BUSINESS')).toEqual([50_000, 90_000, 140_000, 0, 140_000]);
    expect(column(saved, 'BUSINESS').currentYear).toEqual({
      amount: 90_000,
      computedAmount: LOSS,
      source: 'MANUAL',
    });
    expect(saved.otherLossDetails).toBe('Example merger loss');

    const cleared = await update({
      cells: [{ column: 'BUSINESS', row: 'CURRENT_YEAR', amount: null }],
    });
    expect(rows(cleared, 'BUSINESS')).toEqual([50_000, LOSS, 150_000, 0, 150_000]);
    expect(rows(cleared, 'OTHER')[0]).toBe(10);
    expect(cleared.otherLossDetails).toBe('Example merger loss');
    // what the save returned is what a read returns
    expect(await report()).toEqual(cleared);

    expect(codes(await update({ otherLossDetails: null }))).toEqual(['OTHER_LOSS_DETAILS_MISSING']);
    // another year is untouched
    expect(rows(await report(PROFIT_YEAR), 'BUSINESS')[0]).toBeNull();
  });

  it('proposes the carried loss in a profit year, and warns while it is not entered', async () => {
    await withOwnerClient(async client => {
      await client.query(
        `UPDATE ${qualifyTable('businesses_admin')}
         SET deferred_tax_asset_tax_category_id = $2 WHERE id = $1`,
        [OWNER_ID, DEFERRED_TAX_ENTITY],
      );
      await insertLedger(client, `${LOSS_YEAR}-12-31`, DEFERRED_TAX_ENTITY, CUSTOMER_ENTITY, 23_000);
    });
    // the asset is made at the end of the loss year: only the next year carries it in
    expect(codes(await report(LOSS_YEAR))).toEqual(['OPENING_NOT_CONFIRMED']);
    const before = await report(PROFIT_YEAR);
    expect(before.required).toBe(false);
    expect(codes(before)).toEqual(['OPENING_MISSING']);

    const after = await update(
      { cells: [{ column: 'BUSINESS', row: 'OPENING', amount: LOSS }] },
      PROFIT_YEAR,
    );
    expect(rows(after, 'BUSINESS')).toEqual([LOSS, null, LOSS, PROFIT, LOSS - PROFIT]);
    expect(codes(after)).toEqual(['UTILIZATION_PROPOSED']);
  });

  it("offers what last year's form 1344 carries, before what is typed on its form 1214", async () => {
    await execute(UPDATE_1214, {
      year: LOSS_YEAR,
      input: { amountOverrides: [{ code: '086', amount: 55_555 }, { code: '126', amount: 700 }] },
    });
    // last year's form computes a loss, but nobody said whether there were earlier ones
    expect(column(await report(PROFIT_YEAR), 'BUSINESS').opening).toMatchObject({
      suggestedAmount: 55_555,
      suggestedFrom: 'FORM_1214',
    });
    await update({ cells: [{ column: 'BUSINESS', row: 'OPENING', amount: 0 }] });
    const next = await report(PROFIT_YEAR);
    expect(column(next, 'BUSINESS').opening).toEqual({
      amount: null,
      computedAmount: null,
      suggestedAmount: LOSS,
      suggestedFrom: 'FORM_1344',
      source: 'EMPTY',
    });
    expect(column(next, 'BUILDING_RENTAL').opening).toMatchObject({
      suggestedAmount: 700,
      suggestedFrom: 'FORM_1214',
    });
    expect(column(await report(LOSS_YEAR), 'BUSINESS').opening.suggestedAmount).toBeNull();
  });

  it('fills form 1214, and both forms say when a figure typed there is another one', async () => {
    type Report1214 = {
      report1214: {
        amounts: Array<{ code: string; amount: number; source: string; computedAmount: number }>;
        validation: { warnings: Array<{ ruleId: string; code: string | null; message: string }> };
      };
    };
    const read1214 = async () => {
      const { report1214 } = await execute<Report1214>(REPORT_1214_QUERY, { year: PROFIT_YEAR });
      return {
        business: report1214.amounts.find(({ code }) => code === '086'),
        warnings: report1214.validation.warnings.filter(({ code }) => code === '086'),
      };
    };
    const carried = LOSS - PROFIT;
    const cells = [{ column: 'BUSINESS', row: 'OPENING', amount: LOSS }];
    expect(codes(await update({ cells }, PROFIT_YEAR))).not.toContain('FORM_1214_DIFFERS');
    const attached = await execute<{
      report1214: { declarationDefaults: { form1344Attached: boolean | null } };
    }>(DECLARATIONS_1214, { year: PROFIT_YEAR });
    expect(attached.report1214.declarationDefaults.form1344Attached).toBe(true);
    expect(await read1214()).toEqual({
      business: { code: '086', amount: carried, source: 'COMPUTED', computedAmount: carried },
      warnings: [],
    });

    await execute(UPDATE_1214, {
      year: PROFIT_YEAR,
      input: { amountOverrides: [{ code: '086', amount: 777 }] },
    });
    const { business, warnings } = await read1214();
    expect(business).toMatchObject({ amount: 777, source: 'OVERRIDE', computedAmount: carried });
    expect(warnings).toHaveLength(1);
    expect(warnings[0].message).toMatch(new RegExp(`777.*${carried}`));
    expect(codes(await report(PROFIT_YEAR))).toContain('FORM_1214_DIFFERS');
  });

  it('does not fill form 1214 before row 1 is typed, and says why there', async () => {
    const query = async () => {
      const { report1214 } = await execute<{
        report1214: {
          amounts: Array<{ code: string; amount: number }>;
          validation: { warnings: Array<{ ruleId: string; code: string | null }> };
        };
      }>(REPORT_1214_QUERY, { year: PROFIT_YEAR });
      return {
        amount: report1214.amounts.find(({ code }) => code === '086')?.amount,
        rules: report1214.validation.warnings
          .filter(({ code }) => code === '086')
          .map(({ ruleId }) => ruleId),
      };
    };
    // a loss of the year alone: the income of the year uses up part of it
    const loss = { column: 'BUSINESS', row: 'CURRENT_YEAR', amount: LOSS };
    await update({ cells: [loss] }, PROFIT_YEAR);
    expect(await query()).toEqual({
      amount: undefined,
      rules: ['accounter.amounts.form1344OpeningMissing'],
    });
    await update({ cells: [{ column: 'BUSINESS', row: 'OPENING', amount: 0 }] }, PROFIT_YEAR);
    expect(await query()).toEqual({ amount: LOSS - PROFIT, rules: [] });
  });

  it('can be filled in after the ledger of the year is locked', async () => {
    await withOwnerClient(client =>
      client.query(
        `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $2 WHERE id = $1`,
        [OWNER_ID, `${PROFIT_YEAR}-12-31`],
      ),
    );
    const cells = [{ column: 'BUSINESS', row: 'OPENING', amount: 5 }];
    expect(rows(await update({ cells }), 'BUSINESS')[0]).toBe(5);
  });

  it('keeps an amount typed equal to the computed one when the books change', async () => {
    const cells = [{ column: 'BUSINESS', row: 'CURRENT_YEAR', amount: LOSS }];
    expect(column(await update({ cells }), 'BUSINESS').currentYear.source).toBe('MANUAL');
    await withOwnerClient(client =>
      insertLedger(client, `${LOSS_YEAR}-05-10`, DONATIONS_ENTITY, CUSTOMER_ENTITY, 10_000),
    );
    expect(column(await report(), 'BUSINESS').currentYear).toEqual({
      amount: LOSS,
      computedAmount: LOSS + 10_000,
      source: 'MANUAL',
    });
  });

  it('refuses a year or an amount that cannot be', async () => {
    const badYear = await errorCode(REPORT_QUERY, { year: 1999 }, yoga);
    expect(badYear).toBe('BAD_USER_INPUT');
    const cells = [{ column: 'BUSINESS', row: 'OPENING', amount: -1 }];
    expect(await errorCode(UPDATE, { year: LOSS_YEAR, input: { cells } }, yoga)).toBe(
      'BAD_USER_INPUT',
    );
  });

  describe('access', () => {
    it('is open to the accountant, for reading and writing', async () => {
      await update({ otherLossDetails: 'Example' }, LOSS_YEAR, accountantYoga);
      expect((await report(LOSS_YEAR, accountantYoga)).otherLossDetails).toBe('Example');
    });

    it('is closed to an employee and to another business', async () => {
      const read = { ownerId: OWNER_ID, year: LOSS_YEAR };
      const write = { ...read, input: { otherLossDetails: 'x' } };
      for (const app of [employeeYoga, otherYoga]) {
        expect(await errorCode(REPORT_QUERY, read, app)).toBe('FORBIDDEN');
        expect(await errorCode(UPDATE, write, app)).toBe('FORBIDDEN');
      }
      expect((await report()).otherLossDetails).toBeNull();
    });

    it("hides a business's row from another one, and keeps it from writing it", async () => {
      await update({ otherLossDetails: 'Example' });
      const asBusiness = async <T>(
        active: string,
        scope: string[],
        fn: (client: PoolClient) => Promise<T>,
      ) => {
        const client = await db.getPool().connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `SELECT set_config('app.current_business_id', $1, true),
                    set_config('app.current_business_scope', $2, true)`,
            [active, `{${scope.join(',')}}`],
          );
          return await runAsRlsRole(client, () => fn(client));
        } finally {
          await client.query('ROLLBACK');
          client.release();
        }
      };
      const select = (client: PoolClient) =>
        client.query('SELECT owner_id FROM accounter_schema.report_1344_profiles');
      const change = (client: PoolClient) =>
        client.query(
          'UPDATE accounter_schema.report_1344_profiles SET other_loss_details = NULL WHERE owner_id = $1',
          [OWNER_ID],
        );
      const remove = (client: PoolClient) =>
        client.query('DELETE FROM accounter_schema.report_1344_profiles WHERE owner_id = $1', [
          OWNER_ID,
        ]);

      expect((await asBusiness(OWNER_ID, [OWNER_ID], select)).rows).toHaveLength(1);
      expect((await asBusiness(OTHER_OWNER_ID, [OTHER_OWNER_ID], select)).rows).toHaveLength(0);
      // readable from a wider scope, but written by the active business only
      expect((await asBusiness(OTHER_OWNER_ID, OWNERS, select)).rows).toHaveLength(1);
      expect((await asBusiness(OTHER_OWNER_ID, OWNERS, change)).rowCount).toBe(0);
      expect((await asBusiness(OTHER_OWNER_ID, OWNERS, remove)).rowCount).toBe(0);
      expect((await asBusiness(OWNER_ID, [OWNER_ID], change)).rowCount).toBe(1);
    });
  });
});
