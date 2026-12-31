import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Form 973 end to end: `report973` through the real application with dev-bypass identities. The
 * suite brings its own businesses, users and a small book in 2023: a revenue of 30,000 shekels from
 * an Israeli customer and 70,000 from a US one, so the taxable income is 100,000 and a preferred
 * enterprise in Area A has it in row 36 at 7.5%. The US customer holds 70% of the revenue: the 901א
 * competitiveness test is met. One employee of the owner is paid 10,000 a month all year; another
 * row, of an employee of the other business, must not count.
 *
 * Also checked: the salaries of Part E, field 5 against `report901a`, the allowed columns of Part F,
 * and the grand total being absent when the books were not read.
 *
 * It covers the access rules (role, tenant, year), a year with no regime (`required: false`),
 * the profile's answers and overrides in the form, the Part F reconciliation, and the books of a
 * business that is not the active one failing to load.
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
                throw new Error(`${String(key)} is stubbed in the form 973 report test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
/** The report's business: the active business of USER and ACCOUNTANT_USER */
const OWNER_ID = makeUUID('business', 'report-973-owner');
/** A second business of USER that is not the active one */
const OTHER_OWNER_ID = makeUUID('business', 'report-973-other-owner');
const USER_ID = makeUUID('user', 'report-973-user');
const ACCOUNTANT_USER_ID = makeUUID('user', 'report-973-accountant');
/** Owner of the other business only: outside the read scope of the report's business */
const OTHER_USER_ID = makeUUID('user', 'report-973-other-user');
/** Owner of the report's business, but only an employee of the other business */
const WEAK_USER_ID = makeUUID('user', 'report-973-weak-user');

const YEAR = 2023;
const id = (name: string) => makeUUID('report-973-test', name);
const REVENUE_ENTITY = id('revenue');
const CUSTOMER_ENTITY = id('customer');
const CHARGE = id('charge');
const US_CUSTOMER_ENTITY = id('us-customer');
const US_CHARGE = id('us-charge');
const EMPLOYEE_ENTITY = id('employee');
/** An employee of the other business, whose salary row is visible but must not count */
const OTHER_EMPLOYEE_ENTITY = id('other-employee');
/** A consultant of the owner, paid like an employee: left out of rows 31 and 33 */
const CONSULTANT_ENTITY = id('consultant');
const ISRAEL_REVENUE = 30_000;
const US_REVENUE = 70_000;
const REVENUE = ISRAEL_REVENUE + US_REVENUE;
const MONTHLY_SALARY = 10_000;

const CELL = /* GraphQL */ `
  id
  cellId
  part
  label
  footnote
  kind
  options
  numberValue
  textValue
  source
  computedNumberValue
  computedTextValue
`;

const REPORT_QUERY = /* GraphQL */ `
  query Report973Integration($ownerId: UUID, $year: Int!) {
    report973(ownerId: $ownerId, year: $year) {
      id
      year
      owner {
        id
      }
      required
      regimeCodes
      version
      applicableParts {
        part
        status
      }
      partFRows {
        row
        status
        formColumns
        allowedColumns
      }
      header {
        companyName
        fileNumber
        address
        assessingOffice
        incorporationDate
      }
      partA {
        ${CELL}
      }
      partC {
        cells {
          ${CELL}
        }
        activeAssets {
          id
          ownerId
          kind
          description
          developmentStartDate
          fromYear
          toYear
          productGroup
          openingQualifyingRd
          openingTotalRd
          openingAsOfYear
        }
      }
      partE {
        cells {
          ${CELL}
        }
        rows {
          row
          label
          baseline
          year
          changeAmount
          changeRate
        }
        effectiveBaselineSourceYear
      }
      partF {
        cells {
          ${CELL}
        }
        totals {
          cellId
          column
          label
          amount
        }
        grandTotal
      }
      declaration {
        ${CELL}
      }
      booksStatus
      reconciliation {
        booksTotal
        formTotal
        difference
        withinTolerance
        skipped
      }
      issues {
        id
        ruleId
        severity
        message
        path
        part
      }
    }
  }
`;

const REPORT_901A_QUERY = /* GraphQL */ `
  query Report973IntegrationCompetitiveness($year: Int!) {
    report901a(ownerId: null, year: $year) {
      competitiveness {
        met
      }
    }
  }
`;

const INSERT_REGIME = /* GraphQL */ `
  mutation Report973IntegrationRegime($ownerId: UUID, $input: TaxIncentiveRegimeInput!) {
    insertTaxIncentiveRegime(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

const INSERT_ASSET = /* GraphQL */ `
  mutation Report973IntegrationAsset($ownerId: UUID, $input: BenefitedIntangibleAssetInput!) {
    insertBenefitedIntangibleAsset(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

const UPDATE_PROFILE = /* GraphQL */ `
  mutation Report973IntegrationProfile($year: Int!, $input: Report973ProfileInput!) {
    updateReport973Profile(year: $year, input: $input) {
      id
    }
  }
`;

type Cell = {
  id: string;
  cellId: string;
  part: string;
  label: string;
  footnote: number | null;
  kind: string;
  options: string[] | null;
  numberValue: number | null;
  textValue: string | null;
  source: 'COMPUTED' | 'OVERRIDE' | 'INPUT';
  computedNumberValue: number | null;
  computedTextValue: string | null;
};

type Report973 = {
  id: string;
  year: number;
  owner: { id: string };
  required: boolean;
  regimeCodes: string[];
  version: string | null;
  applicableParts: { part: string; status: string }[];
  partFRows: { row: number; status: string; formColumns: string[]; allowedColumns: string[] }[];
  header: Record<string, string | null>;
  partA: Cell[];
  partC: {
    cells: Cell[];
    activeAssets: {
      id: string;
      ownerId: string;
      kind: string;
      description: string;
      developmentStartDate: string;
      fromYear: number;
      toYear: number | null;
      productGroup: string | null;
      openingQualifyingRd: number;
      openingTotalRd: number;
      openingAsOfYear: number | null;
    }[];
  };
  partE: {
    cells: Cell[];
    rows: {
      row: number;
      label: string;
      baseline: number | null;
      year: number | null;
      changeAmount: number | null;
      changeRate: number | null;
    }[];
    effectiveBaselineSourceYear: number | null;
  };
  partF: {
    cells: Cell[];
    totals: { cellId: string; column: string; label: string; amount: number }[];
    grandTotal: number | null;
  };
  declaration: Cell[];
  booksStatus: 'LOADED' | 'SKIPPED' | 'FAILED';
  reconciliation: {
    booksTotal: number;
    formTotal: number;
    difference: number;
    withinTolerance: boolean;
    skipped: boolean;
  } | null;
  issues: {
    id: string;
    ruleId: string;
    severity: 'ERROR' | 'WARNING' | 'INFO';
    message: string;
    path: string | null;
    part: string | null;
  }[];
};

type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

let db: TestDatabase;
type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let yoga: Yoga;
let accountantYoga: Yoga;
let otherYoga: Yoga;
let weakYoga: Yoga;

async function executeRaw<T>(
  query: string,
  variables: Record<string, unknown> = {},
  app: Yoga = yoga,
) {
  const response = await app.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse<T>;
}

async function execute<T>(
  query: string,
  variables: Record<string, unknown> = {},
  app: Yoga = yoga,
): Promise<T> {
  const json = await executeRaw<T>(query, variables, app);
  expect(json.errors).toBeUndefined();
  return json.data!;
}

async function withOwnerClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [OWNER_ID]);
    return await fn(client);
  } finally {
    client.release();
  }
}

/**
 * Creates a business of its own (financial entity, business, admin business and an admin context
 * copied from the seeded admin's, which only reads it).
 */
async function createBusiness(
  client: PoolClient,
  businessId: string,
  name: string,
  details: { vatNumber?: string; assessingOffice?: string } = {},
) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [businessId, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number, address, city)
     VALUES ($1, 'ISR', $1, $2, $3, $4)`,
    [businessId, details.vatNumber ?? null, details.vatNumber ? '1 Example St' : null, details.vatNumber ? 'Tel Aviv' : null],
  );
  await client.query(
    `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
    [businessId],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id, tax_assessing_office)
     VALUES ($1, $1, $2)`,
    [businessId, details.assessingOffice ?? null],
  );
  await copyAdminContext(client, SEEDED_ADMIN_ID, businessId);
}

async function removeProfileAndRegimes() {
  await withOwnerClient(async client => {
    for (const table of [
      'benefited_intangible_assets',
      'tax_incentive_regimes',
      'report_973_profiles',
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = ANY($1)`, [
        [OWNER_ID, OTHER_OWNER_ID],
      ]);
    }
  });
}

async function removeBooks() {
  const charges = [CHARGE, US_CHARGE];
  const entities = [REVENUE_ENTITY, CUSTOMER_ENTITY, US_CUSTOMER_ENTITY];
  const employees = [EMPLOYEE_ENTITY, OTHER_EMPLOYEE_ENTITY, CONSULTANT_ENTITY];
  await withOwnerClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('salaries')} WHERE employee_id = ANY($1)`, [
      employees,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('employees')} WHERE business_id = ANY($1)`, [
      employees,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = ANY($1)`, [
      charges,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = ANY($1)`, [charges]);
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [
      [CUSTOMER_ENTITY, US_CUSTOMER_ENTITY, ...employees],
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      [...entities, ...employees],
    ]);
  });
}

async function removeOwners() {
  await removeProfileAndRegimes();
  await removeBooks();
  const ids = [OWNER_ID, OTHER_OWNER_ID];
  await withOwnerClient(async client => {
    await client.query(
      `DELETE FROM ${qualifyTable('corporate_tax_variables')} WHERE owner_id = ANY($1)`,
      [ids],
    );
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = ANY($1)`, [ids]);
    await client.query(
      `DELETE FROM ${qualifyTable('business_users')} WHERE business_id = ANY($1) OR user_id = ANY($2)`,
      [ids, [USER_ID, ACCOUNTANT_USER_ID, OTHER_USER_ID, WEAK_USER_ID]],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [ids]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [ids],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      ids,
    ]);
  });
}

/**
 * The report's business (with its identity, a corporate tax rate and the sort codes) and a second
 * one, plus the memberships: USER owns both and OWNER_ID is its active (primary, most recently
 * updated) one; the accountant belongs to OWNER_ID alone; the weak user owns OWNER_ID and is only
 * an employee of the other business; the other user belongs to the other business alone.
 */
async function createOwners() {
  await removeOwners();
  await withOwnerClient(async client => {
    await createBusiness(client, OWNER_ID, 'Form 973 owner', {
      vatNumber: '514000009',
      assessingOffice: 'Tel Aviv 3',
    });
    await createBusiness(client, OTHER_OWNER_ID, 'Form 973 other owner');
    for (const [userId, businessId, role] of [
      [USER_ID, OTHER_OWNER_ID, 'business_owner'],
      [OTHER_USER_ID, OTHER_OWNER_ID, 'business_owner'],
      [WEAK_USER_ID, OTHER_OWNER_ID, 'employee'],
      [USER_ID, OWNER_ID, 'business_owner'],
      [WEAK_USER_ID, OWNER_ID, 'business_owner'],
      [ACCOUNTANT_USER_ID, OWNER_ID, 'accountant'],
    ]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, $3)`,
        [userId, businessId, role],
      );
    }
    // the primary membership is the most recently updated one
    await client.query(
      `UPDATE ${qualifyTable('business_users')} SET updated_at = now() + interval '1 minute'
       WHERE user_id = ANY($1) AND business_id = $2`,
      [[USER_ID, WEAK_USER_ID], OWNER_ID],
    );
    // the tax computation needs a corporate tax rate
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, '2000-01-01', 23, 23, $1)`,
      [OWNER_ID],
    );
  });
}

/**
 * Two revenue records in `YEAR`, 30,000 shekels from an Israeli customer and 70,000 from a US one,
 * and the salaries of the owner's one employee (and a row of the other business's employee).
 */
async function seedBooks() {
  await removeBooks();
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OWNER_ID]);
    await client.query(
      `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES (810, 'Revenue', $1)
       ON CONFLICT (key, owner_id) DO NOTHING`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code, irs_code)
       VALUES ($1, 'Form 973 test revenue', 'tax_category', $2, 810, 1010)`,
      [REVENUE_ENTITY, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Form 973 test customer', 'business', $2)`,
      [CUSTOMER_ENTITY, OWNER_ID],
    );
    for (const [entity, name, country] of [
      [CUSTOMER_ENTITY, 'Form 973 test customer', 'ISR'],
      [US_CUSTOMER_ENTITY, 'Form 973 test US customer', 'USA'],
    ] as const) {
      if (entity === US_CUSTOMER_ENTITY) {
        await client.query(
          `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
           VALUES ($1, $2, 'business', $3)`,
          [entity, name, OWNER_ID],
        );
      }
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, owner_id, country) VALUES ($1, $2, $3)`,
        [entity, OWNER_ID, country],
      );
    }
    for (const [charge, customer, amount] of [
      [CHARGE, CUSTOMER_ENTITY, ISRAEL_REVENUE],
      [US_CHARGE, US_CUSTOMER_ENTITY, US_REVENUE],
    ] as const) {
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, 'form 973 test')`,
        [charge, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, currency, invoice_date, value_date,
            debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
         VALUES ($1, $2, 'ILS', $3, $3, $4, $5, $6, $5)`,
        [OWNER_ID, charge, `${YEAR}-04-10`, customer, amount, REVENUE_ENTITY],
      );
    }
    // the owner's employee is a controlling shareholder: counted, and reported as information
    for (const [employee, employer, employmentType, controllingShareholder] of [
      [EMPLOYEE_ENTITY, OWNER_ID, 'ISRAELI_EMPLOYEE', true],
      [OTHER_EMPLOYEE_ENTITY, OTHER_OWNER_ID, 'ISRAELI_EMPLOYEE', false],
      [CONSULTANT_ENTITY, OWNER_ID, 'CONSULTANT', false],
    ] as const) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'business', $3)`,
        [employee, `Form 973 test employee ${employee}`, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, owner_id, country) VALUES ($1, $2, 'ISR')`,
        [employee, OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('employees')}
           (business_id, owner_id, employer, start_work_date, employment_type, controlling_shareholder)
         VALUES ($1, $2, $3, '2020-01-01', $4, $5)`,
        [employee, OWNER_ID, employer, employmentType, controllingShareholder],
      );
      // the other business's employee and the consultant are paid more: counting those rows would show
      const monthly = employee === EMPLOYEE_ENTITY ? MONTHLY_SALARY : MONTHLY_SALARY * 10;
      for (let month = 1; month <= 12; month++) {
        await client.query(
          `INSERT INTO ${qualifyTable('salaries')}
             (month, employee_id, owner_id, employer, direct_payment_amount, base_salary, job_percentage)
           VALUES ($1, $2, $3, $4, $5, $5, 100)`,
          [`${YEAR}-${String(month).padStart(2, '0')}`, employee, OWNER_ID, employer, monthly],
        );
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const preferredInArea = (developmentArea: 'AREA_A' | 'OTHER') => ({
  regime: 'PREFERRED_ENTERPRISE',
  isIndustrial: true,
  developmentArea,
  fromYear: 2020,
  toYear: null,
  electionYear: null,
  form908FiledOn: null,
});

const insertRegime = (input: Record<string, unknown>) =>
  execute(INSERT_REGIME, { ownerId: OWNER_ID, input });

const technologyRegime = {
  regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
  isIndustrial: false,
  developmentArea: 'OTHER',
  fromYear: 2020,
  toYear: null,
  electionYear: null,
  form908FiledOn: null,
};

const softwareAsset = {
  kind: 'SOFTWARE',
  description: 'Example platform',
  developmentStartDate: '2019-06-01',
  fromYear: 2021,
  toYear: null,
  productGroup: null,
  openingQualifyingRd: 800_000,
  openingTotalRd: 1_000_000,
  openingAsOfYear: 2020,
};

const insertAsset = (input: Record<string, unknown>) =>
  execute(INSERT_ASSET, { ownerId: OWNER_ID, input });

const updateProfile = (input: Record<string, unknown>, year = YEAR) =>
  execute(UPDATE_PROFILE, { year, input });

const report = (year = YEAR, ownerId: string | null = null, app: Yoga = yoga) =>
  execute<{ report973: Report973 }>(REPORT_QUERY, { ownerId, year }, app).then(
    data => data.report973,
  );

const cell = (cells: Cell[], cellId: string) => cells.find(found => found.cellId === cellId);
const issue = (result: Report973, ruleId: string) =>
  result.issues.find(found => found.ruleId === ruleId);

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await createOwners();
  await seedBooks();

  const { application, transformedSchema } = await createGraphQLApp(env, db.getPool());
  const yogaFor = (userId: string) =>
    createYoga({
      maskedErrors: false,
      logging: false,
      plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
      context: () => ({
        env,
        pool: db.getPool(),
        rawAuth: { authType: 'devBypass', token: userId },
      }),
    });
  yoga = yogaFor(USER_ID);
  accountantYoga = yogaFor(ACCOUNTANT_USER_ID);
  otherYoga = yogaFor(OTHER_USER_ID);
  weakYoga = yogaFor(WEAK_USER_ID);
});

beforeEach(removeProfileAndRegimes);

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwners();
});

describe('report 973', () => {
  it('builds the form of a year with no regime, not required', async () => {
    const result = await report();
    expect(result.id).toBe(`form-973:${OWNER_ID}:${YEAR}`);
    expect(result.owner.id).toBe(OWNER_ID);
    expect(result.required).toBe(false);
    expect(result.regimeCodes).toEqual([]);
    expect(result.version).toBe('2021-10');
    expect(issue(result, '973.regime.noneActive')?.severity).toBe('INFO');
    // the identity comes from the business and the admin business
    expect(result.header).toMatchObject({
      companyName: 'Form 973 owner',
      fileNumber: '514000009',
      address: '1 Example St, Tel Aviv',
      assessingOffice: 'Tel Aviv 3',
    });
    expect(cell(result.partA, 'A.taxYear')?.numberValue).toBe(YEAR);
    expect(cell(result.partA, 'A.f2.areaA')).toMatchObject({ textValue: '☐', kind: 'CHECKBOX' });
    expect(result.booksStatus).toBe('LOADED');
    expect(result.applicableParts.find(found => found.part === 'B')?.status).toBe(
      'NOT_APPLICABLE',
    );
  });

  it('fills a preferred enterprise in Area A from its regime, the books and the profile', async () => {
    await insertRegime(preferredInArea('AREA_A'));
    await updateProfile({
      groupFigures: { groupEmployees: 30, groupSalaries: 3_000_000 },
      partEBaseline: { israelEmployees: 10, israelSalaries: 1_000_000, groupEmployees: 20, groupSalaries: 2_000_000 },
      competitiveEnterprise: { indirect: true },
      declaration: { signerName: 'Dana Example', signerRole: 'CFO', signedOn: '2024-03-31' },
    });
    const result = await report();

    expect(result.required).toBe(true);
    expect(result.regimeCodes).toEqual(['PFE']);
    expect(result.partFRows.map(found => [found.row, found.status])).toEqual([
      [35, 'NOT_APPLICABLE'],
      [36, 'AVAILABLE'],
      [37, 'NOT_APPLICABLE'],
      [38, 'AVAILABLE'],
    ]);

    // Part A: field 2 ticks Area A, field 5 is the indirect answer of the profile
    expect(cell(result.partA, 'A.f2.areaA')?.textValue).toBe('☑');
    expect(cell(result.partA, 'A.f2.other')?.textValue).toBe('☐');
    expect(cell(result.partA, 'A.f5.indirect')).toMatchObject({ textValue: '☑', source: 'INPUT' });
    // the regime records no approval status: field 3 stays blank (never "לא") and is warned about
    expect(cell(result.partA, 'A.f3.status')?.textValue).toBeNull();
    expect(issue(result, '973.partA.approvalUnanswered')).toMatchObject({
      severity: 'WARNING',
      path: 'A.f3.status',
    });
    expect(cell(result.partA, 'A.f2.areaA')).toMatchObject({ part: 'A', footnote: 2 });
    expect(issue(result, '973.partA.identityMissing')?.path).toBe('A.incorporationDate');
    expect(issue(result, '973.partA.competitiveUnanswered')).toBeUndefined();

    // Part F: the whole taxable income in row 36 at the Area A rate of a preferred enterprise
    expect(cell(result.partF.cells, 'F.r36.c7_5')).toMatchObject({
      numberValue: REVENUE,
      source: 'COMPUTED',
      computedNumberValue: REVENUE,
    });
    expect(result.partF.totals.find(found => found.column === 'C7_5')?.amount).toBe(REVENUE);
    expect(result.partF.grandTotal).toBe(REVENUE);
    expect(result.reconciliation).toEqual({
      booksTotal: REVENUE,
      formTotal: REVENUE,
      difference: 0,
      withinTolerance: true,
      skipped: false,
    });
    expect(issue(result, '973.partF.defaultAssumesAllPreferred')?.severity).toBe('INFO');
    // the columns a person may fill, for the client to cross out the rest
    const allowed = (row: number) => result.partFRows.find(found => found.row === row)?.allowedColumns;
    // the paper matrix is the same for every company; the blank cells of it carry their label
    expect(result.partFRows.find(found => found.row === 35)).toMatchObject({
      formColumns: ['C6', 'C7_5', 'C12'],
      allowedColumns: [],
    });
    expect(result.partFRows.find(found => found.row === 36)?.formColumns).toEqual([
      'C5',
      'C7_5',
      'C8',
      'C16',
      'CORP',
    ]);
    const blank = cell(result.partF.cells, 'F.r36.c16');
    expect(blank).toMatchObject({ numberValue: null, source: 'COMPUTED', kind: 'NUMBER' });
    expect(blank?.label).toContain('16%');
    expect(allowed(36)).toContain('C7_5');
    expect(allowed(36)).not.toContain('C16');
    expect(result.partF.totals.find(found => found.column === 'C7_5')?.cellId).toBe('F.total.c7_5');

    // Part E: the Israel rows come from the owner's salaries (the other business's row is not
    // counted), the baseline and the group figures from the profile
    expect(cell(result.partE.cells, 'E.r31.baseline')).toMatchObject({
      numberValue: 10,
      source: 'INPUT',
    });
    expect(result.partE.rows.find(found => found.row === 31)).toMatchObject({
      baseline: 10,
      year: 1,
      changeAmount: -9,
    });
    expect(result.partE.rows.find(found => found.row === 33)).toMatchObject({
      baseline: 1_000_000,
      year: MONTHLY_SALARY * 12,
      changeAmount: MONTHLY_SALARY * 12 - 1_000_000,
    });
    expect(result.partE.rows.find(found => found.row === 32)).toMatchObject({
      baseline: 20,
      year: 30,
      changeAmount: 10,
      changeRate: 50,
    });
    expect(result.partE.effectiveBaselineSourceYear).toBe(YEAR);
    // the consultant's 12 rows are left out of rows 31 and 33 and reported; the controlling
    // shareholder (the one counted employee) is included and reported as information
    const excluded = issue(result, '973.partE.workersExcluded');
    expect(excluded?.severity).toBe('WARNING');
    expect(excluded?.message).toContain('12 salary rows of 1 worker whose kind is not Israeli employee');
    expect(excluded?.message).toContain(String(YEAR));
    const shareholders = issue(result, '973.partE.controllingShareholdersIncluded');
    expect(shareholders?.severity).toBe('INFO');
    expect(shareholders?.message).toContain('1 controlling shareholder is included');

    // the declaration
    expect(cell(result.declaration, 'DECLARATION.name')).toMatchObject({
      textValue: 'Dana Example',
      source: 'INPUT',
    });
    expect(cell(result.declaration, 'DECLARATION.date')?.textValue).toBe('31/03/2024');
  });

  describe('Part C', () => {
    it('ticks the box of the active asset of a technological enterprise', async () => {
      await insertRegime(technologyRegime);
      await insertAsset(softwareAsset);
      // an asset that ended before the year is not part of it
      await insertAsset({ ...softwareAsset, kind: 'PATENT', fromYear: 2018, toYear: 2021 });
      const result = await report();

      expect(result.applicableParts.find(found => found.part === 'C')?.status).toBe('AVAILABLE');
      expect(cell(result.partC.cells, 'C.f18.software')).toMatchObject({
        part: 'C',
        kind: 'CHECKBOX',
        textValue: '☑',
        source: 'COMPUTED',
      });
      expect(cell(result.partC.cells, 'C.f18.software.description')).toMatchObject({
        kind: 'TEXT',
        textValue: 'Example platform',
      });
      expect(cell(result.partC.cells, 'C.f18.patent')).toMatchObject({ textValue: '☐' });
      expect(result.partC.activeAssets).toEqual([
        {
          id: expect.any(String),
          ownerId: OWNER_ID,
          kind: 'SOFTWARE',
          description: 'Example platform',
          developmentStartDate: '2019-06-01',
          fromYear: 2021,
          toYear: null,
          productGroup: null,
          openingQualifyingRd: 800_000,
          openingTotalRd: 1_000_000,
          openingAsOfYear: 2020,
        },
      ]);
      expect(issue(result, '973.partC.noAsset')).toBeUndefined();
      expect(issue(result, '973.partC.multipleAssets')).toBeUndefined();
    });

    it('warns of a technological enterprise with no asset, and of several ungrouped ones', async () => {
      await insertRegime(technologyRegime);
      const none = await report();
      expect(issue(none, '973.partC.noAsset')).toMatchObject({ severity: 'WARNING', part: 'C' });
      expect(none.partC.activeAssets).toEqual([]);

      await insertAsset(softwareAsset);
      await insertAsset({ ...softwareAsset, kind: 'OTHER_KNOWHOW', description: 'Know-how' });
      const several = await report();
      expect(issue(several, '973.partC.noAsset')).toBeUndefined();
      expect(issue(several, '973.partC.multipleAssets')).toMatchObject({
        severity: 'WARNING',
        part: 'C',
      });
      expect(several.partC.activeAssets).toHaveLength(2);
    });

    it('is crossed out for a preferred enterprise: no cells, no assets, no issue', async () => {
      await insertRegime(preferredInArea('AREA_A'));
      await insertAsset(softwareAsset);
      const result = await report();
      expect(result.applicableParts.find(found => found.part === 'C')?.status).toBe(
        'NOT_APPLICABLE',
      );
      expect(result.partC).toEqual({ cells: [], activeAssets: [] });
      expect(result.issues.filter(found => found.ruleId.startsWith('973.partC.'))).toEqual([]);
    });

    it('takes an override of a Part C cell from the profile', async () => {
      await insertRegime(technologyRegime);
      await insertAsset(softwareAsset);
      await updateProfile({
        cellOverrides: [{ cellId: 'C.f18.software.description', textValue: 'Edited text' }],
      });
      const result = await report();
      expect(cell(result.partC.cells, 'C.f18.software.description')).toMatchObject({
        textValue: 'Edited text',
        source: 'OVERRIDE',
        computedTextValue: 'Example platform',
      });
    });
  });

  it('puts the income in the other-area column outside Area A', async () => {
    await insertRegime(preferredInArea('OTHER'));
    const result = await report();
    expect(cell(result.partF.cells, 'F.r36.c16')?.numberValue).toBe(REVENUE);
    expect(cell(result.partF.cells, 'F.r36.c7_5')?.numberValue ?? null).toBeNull();
  });

  it('shows an override next to the computed value and reconciles with the books', async () => {
    await insertRegime(preferredInArea('AREA_A'));
    await updateProfile({
      cellOverrides: [
        { cellId: 'F.r36.c7_5', numberValue: 80_000 },
        { cellId: 'A.assessingOffice', textValue: 'Haifa 1' },
        { cellId: 'A.nowhere', numberValue: 1 },
      ],
    });
    const result = await report();
    expect(cell(result.partF.cells, 'F.r36.c7_5')).toMatchObject({
      numberValue: 80_000,
      source: 'OVERRIDE',
      computedNumberValue: REVENUE,
    });
    expect(cell(result.partA, 'A.assessingOffice')).toMatchObject({
      textValue: 'Haifa 1',
      source: 'OVERRIDE',
      computedTextValue: 'Tel Aviv 3',
    });
    expect(result.header.assessingOffice).toBe('Haifa 1');
    expect(result.reconciliation).toMatchObject({ difference: -20_000, withinTolerance: false });
    expect(issue(result, '973.partF.totalMismatch')?.severity).toBe('WARNING');
    expect(issue(result, '973.override.unknownCell')?.path).toBe('A.nowhere');
    // errors first
    const severities = result.issues.map(found => found.severity);
    expect(severities).toEqual(
      [...severities].toSorted((a, b) => 'EWI'.indexOf(a[0]!) - 'EWI'.indexOf(b[0]!)),
    );
  });

  it('says so when the tax computation of a business that is not the active one fails', async () => {
    const result = await report(YEAR, OTHER_OWNER_ID);
    expect(result.owner.id).toBe(OTHER_OWNER_ID);
    // it was tried, and that business has no corporate tax rate
    expect(result.booksStatus).toBe('FAILED');
    expect(result.reconciliation).toBeNull();
    expect(issue(result, '973.books.failed')).toMatchObject({ severity: 'WARNING', part: 'F' });
    // nothing was read: no total, rather than a zero that looks like a real answer
    expect(result.partF.grandTotal).toBeNull();
    expect(result.partF.totals).toEqual([]);
    expect(issue(result, '973.partF.totalMismatch')).toBeUndefined();
    expect(issue(result, '973.partF.reconciliationSkipped')).toBeUndefined();
  });

  it('fills field 5 from the 901א competitiveness test, and says so when it is unavailable', async () => {
    await insertRegime(preferredInArea('AREA_A'));
    const { report901a } = await execute<{ report901a: { competitiveness: { met: boolean } } }>(
      REPORT_901A_QUERY,
      { year: YEAR },
    );
    // the US customer has 70% of the revenue: no market over 75%, and one of at least 25%
    expect(report901a.competitiveness.met).toBe(true);
    const result = await report();
    expect(cell(result.partA, 'A.f5.direct')).toMatchObject({ textValue: '☑' });
    expect(issue(result, '973.competitiveness.unavailable')).toBeUndefined();
  });

  it('answers the accountant of the business', async () => {
    const result = await report(YEAR, null, accountantYoga);
    expect(result.owner.id).toBe(OWNER_ID);
    expect(result.booksStatus).toBe('LOADED');
  });

  it("forbids a business outside the caller's read scope", async () => {
    const json = await executeRaw(REPORT_QUERY, { ownerId: OWNER_ID, year: YEAR }, otherYoga);
    expect(json.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(json.data ?? null).toBeNull();
  });

  it('forbids a role that is not allowed in the requested business', async () => {
    // an employee of the other business (while business_owner of the active one)
    const json = await executeRaw(REPORT_QUERY, { ownerId: OTHER_OWNER_ID, year: YEAR }, weakYoga);
    expect(json.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(json.errors?.[0]?.message).toContain('role');
    const own = await executeRaw(REPORT_QUERY, { ownerId: OWNER_ID, year: YEAR }, weakYoga);
    expect(own.errors).toBeUndefined();
  });

  it('rejects a year before the regime existed or in the future', async () => {
    for (const year of [2016, 2999]) {
      const json = await executeRaw(REPORT_QUERY, { ownerId: null, year });
      expect(json.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    }
  });

  it('leaves out of the taxable income what a charge marked with an earlier year books', async () => {
    await insertRegime(preferredInArea('AREA_A'));
    const mark = (belongsToYear: number | null) =>
      execute(
        /* GraphQL */ `
          mutation Report973IntegrationMark($chargeId: UUID!, $belongsToYear: Int) {
            setChargePriorPeriodYear(chargeId: $chargeId, belongsToYear: $belongsToYear) {
              id
            }
          }
        `,
        { chargeId: CHARGE, belongsToYear },
      );
    await mark(YEAR - 1);
    try {
      const result = await report();
      expect(cell(result.partF.cells, 'F.r36.c7_5')?.numberValue).toBe(US_REVENUE);
      expect(result.reconciliation).toMatchObject({
        booksTotal: US_REVENUE,
        formTotal: US_REVENUE,
        withinTolerance: true,
      });
    } finally {
      await mark(null);
    }
    expect((await report()).reconciliation?.booksTotal).toBe(REVENUE);
  });
});
