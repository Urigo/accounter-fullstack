import { createRequire } from 'node:module';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { TestDatabase } from './helpers/db-setup.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Form 901א end to end: ledger records in several countries → `report901a`, reconciled with the
 * Profit & Loss report's revenue line, through the real application with a dev-bypass identity.
 *
 * The books (all in 2017, a year no other suite writes to), in ILS:
 * - an Israeli customer: 10,000
 * - a US customer: 40,000 (invoiced in USD)
 * - a German customer: 30,000
 * - a French customer: 4,000 and an Irish one: 1,000 (each at most 5%: "other markets")
 * - a customer recorded as Israeli (the country default) but invoiced 2,000 in USD
 * Total 87,000. An unattributed 500 (a bank account opposite the revenue) is added by one test.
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
                throw new Error(`${String(key)} is stubbed in the form 901a test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/**
 * The business the suite reports for, with its own books: it is the active business of the test
 * user. Nothing of the seeded admin business, which other suites share and run in parallel with
 * this one, is written (only its admin context is read, to copy it).
 */
const OWNER_ID = makeUUID('business', 'form-901a-owner');
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'form-901a-user');
/** A second business of the same user, which is not the active one */
const OTHER_OWNER_ID = makeUUID('business', 'form-901a-other-owner');
/** Owner of the second business only: outside the read scope of the report's owner */
const OTHER_USER_ID = makeUUID('user', 'form-901a-other-user');
/** Owner of the report's business, but only an employee of the second business */
const WEAK_USER_ID = makeUUID('user', 'form-901a-weak-user');

/** The identity of the report's business, to assert the header */
const OWNER_DETAILS = {
  vatNumber: '514000009',
  hebrewName: 'חברה לדוגמה 901א בע"מ',
  address: 'הרצל 1',
  city: 'תל אביב',
  zipCode: '6100000',
  assessingOffice: 'תל אביב 3',
};
const YEAR = 2017;

const id = (name: string) => makeUUID('form-901a-test', name);

const SORT_CODES = [
  { key: 810, name: 'Revenue' },
  { key: 9202, name: 'Form 901a test: banks' },
];

const CATEGORIES = {
  // 6111 code 1010: sales in Israel
  revenue: { sortCode: 810, irsCode: 1010 },
  bank: { sortCode: 9202, irsCode: null },
} as const;
const CUSTOMERS = {
  israeli: { country: 'ISR' },
  us: { country: 'USA' },
  german: { country: 'DEU' },
  french: { country: 'FRA' },
  irish: { country: 'IRL' },
  misclassified: { country: 'ISR' },
} as const;
type EntityName = keyof typeof CATEGORIES | keyof typeof CUSTOMERS;
const customerName = (name: string) => `Form 901a test ${name} customer`;

const CHARGES = {
  israeli: id('charge-israeli'),
  us: id('charge-us'),
  german: id('charge-german'),
  french: id('charge-french'),
  irish: id('charge-irish'),
  misclassified: id('charge-misclassified'),
  unattributed: id('charge-unattributed'),
};

const REPORT_QUERY = /* GraphQL */ `
  query Report901aIntegration($ownerId: UUID, $year: Int!) {
    report901a(ownerId: $ownerId, year: $year) {
      id
      year
      owner {
        id
      }
      required
      header {
        companyName
        taxFileNumber
        address
        activityDomain
        assessingOffice
        form908FiledOn
        form908Status
        developmentArea
      }
      rows {
        kind
        marketCode
        marketName
        revenue {
          raw
        }
        sharePercent
        population
        meetsPopulationThreshold
        markOnForm
      }
      total {
        raw
      }
      unattributedRevenue {
        raw
      }
      unattributedSharePercent
      populationThreshold
      populationSourceYear
      competitiveness {
        met
        sectorConditionComputed
        singleMarketCap {
          met
          marketCode
          marketName
          sharePercent
          maxSharePercent
        }
        largeMarket {
          met
          marketCode
          marketName
          sharePercent
          requiredSharePercent
        }
      }
      issues {
        code
        severity
        message
      }
    }
  }
`;

const PROFIT_AND_LOSS_QUERY = /* GraphQL */ `
  query Report901aIntegrationProfitAndLoss($year: Int!) {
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

type Report901a = {
  id: string;
  year: number;
  owner: { id: string };
  required: boolean;
  header: {
    companyName: string;
    taxFileNumber: string | null;
    address: string | null;
    activityDomain: string | null;
    assessingOffice: string | null;
    form908FiledOn: string | null;
    form908Status: 'NOT_REQUIRED' | 'FILED' | 'MISSING';
    developmentArea: string | null;
  };
  rows: Array<{
    kind: 'ISRAEL' | 'MARKET' | 'OTHER_MARKETS';
    marketCode: string | null;
    marketName: string | null;
    revenue: { raw: number };
    sharePercent: number;
    population: number | null;
    meetsPopulationThreshold: boolean | null;
    markOnForm: boolean | null;
  }>;
  total: { raw: number };
  unattributedRevenue: { raw: number };
  unattributedSharePercent: number;
  populationThreshold: number;
  populationSourceYear: number;
  competitiveness: {
    met: boolean | null;
    sectorConditionComputed: boolean;
    singleMarketCap: {
      met: boolean | null;
      marketCode: string | null;
      marketName: string | null;
      sharePercent: number | null;
      maxSharePercent: number;
    };
    largeMarket: {
      met: boolean | null;
      marketCode: string | null;
      marketName: string | null;
      sharePercent: number | null;
      requiredSharePercent: number;
    };
  };
  issues: Array<{ code: string; severity: 'ERROR' | 'WARNING' | 'INFO'; message: string }>;
};
type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

let db: TestDatabase;
type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let yoga: Yoga;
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

async function execute<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const json = await executeRaw<T>(query, variables);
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

type Side = { entity: EntityName; local: number; foreign?: number };
async function insertLedgerRecord(
  client: PoolClient,
  chargeId: string,
  record: {
    invoiceDate: string;
    currency?: 'ILS' | 'USD';
    debit: Side;
    credit: Side;
  },
) {
  await client.query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, currency, invoice_date, value_date,
        debit_entity1, debit_local_amount1, debit_foreign_amount1,
        credit_entity1, credit_local_amount1, credit_foreign_amount1)
     VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10)`,
    [
      OWNER_ID,
      chargeId,
      record.currency ?? 'ILS',
      record.invoiceDate,
      id(record.debit.entity),
      record.debit.local,
      record.debit.foreign ?? null,
      id(record.credit.entity),
      record.credit.local,
      record.credit.foreign ?? null,
    ],
  );
}

async function removeRegimesAndProfile() {
  await withOwnerClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('tax_incentive_regimes')} WHERE owner_id = $1`, [
      OWNER_ID,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('report_1214_profiles')} WHERE owner_id = $1 AND year = $2`,
      [OWNER_ID, YEAR],
    );
  });
}

async function removeFixture() {
  await removeRegimesAndProfile();
  await withOwnerClient(async client => {
    const chargeIds = Object.values(CHARGES);
    await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = ANY($1)`, [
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

async function seedFixture({ unattributed = false }: { unattributed?: boolean } = {}) {
  await removeFixture();
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_business_id', $1, true)", [OWNER_ID]);
    for (const { key, name } of SORT_CODES) {
      await client.query(
        `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES ($1, $2, $3)
         ON CONFLICT (key, owner_id) DO NOTHING`,
        [key, name, OWNER_ID],
      );
    }
    for (const [name, { sortCode, irsCode }] of Object.entries(CATEGORIES)) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code, irs_code)
         VALUES ($1, $2, 'tax_category', $3, $4, $5)`,
        [id(name), `Form 901a test ${name}`, OWNER_ID, sortCode, irsCode],
      );
    }
    for (const [name, { country }] of Object.entries(CUSTOMERS)) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'business', $3)`,
        [id(name), customerName(name), OWNER_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, owner_id, country) VALUES ($1, $2, $3)`,
        [id(name), OWNER_ID, country],
      );
    }
    for (const chargeId of Object.values(CHARGES)) {
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
        [chargeId, OWNER_ID, 'form 901a test'],
      );
    }

    const invoice = (
      chargeId: string,
      customer: keyof typeof CUSTOMERS,
      local: number,
      foreign?: number,
    ) =>
      insertLedgerRecord(client, chargeId, {
        invoiceDate: `${YEAR}-04-10`,
        currency: foreign ? 'USD' : 'ILS',
        debit: { entity: customer, local, foreign },
        credit: { entity: 'revenue', local, foreign },
      });
    await invoice(CHARGES.israeli, 'israeli', 10_000);
    await invoice(CHARGES.us, 'us', 40_000, 11_000);
    await invoice(CHARGES.german, 'german', 30_000);
    await invoice(CHARGES.french, 'french', 4000);
    await invoice(CHARGES.irish, 'irish', 1000);
    await invoice(CHARGES.misclassified, 'misclassified', 2000, 550);
    if (unattributed) {
      // a bank account opposite the revenue and nothing else on the charge: no customer
      await insertLedgerRecord(client, CHARGES.unattributed, {
        invoiceDate: `${YEAR}-07-01`,
        debit: { entity: 'bank', local: 500 },
        credit: { entity: 'revenue', local: 500 },
      });
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Creates a business of its own (financial entity, business, admin business and an admin context
 * copied from the seeded admin's, which only reads it). The copy shares the seeded admin's tax
 * categories, which nothing here writes.
 */
async function createBusiness(
  client: PoolClient,
  businessId: string,
  name: string,
  details: Partial<{
    vatNumber: string;
    hebrewName: string;
    address: string;
    city: string;
    zipCode: string;
    assessingOffice: string;
  }> = {},
) {
  await client.query(
    `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)`,
    [businessId, name],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('businesses')}
       (id, country, owner_id, vat_number, hebrew_name, address, city, zip_code)
     VALUES ($1, 'ISR', $1, $2, $3, $4, $5, $6)`,
    [
      businessId,
      details.vatNumber ?? null,
      details.hebrewName ?? null,
      details.address ?? null,
      details.city ?? null,
      details.zipCode ?? null,
    ],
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
  await client.query(
    `CREATE TEMP TABLE form_901a_user_context AS
       SELECT * FROM ${qualifyTable('user_context')} WHERE owner_id = $1`,
    [SEEDED_ADMIN_ID],
  );
  await client.query('UPDATE form_901a_user_context SET owner_id = $1', [businessId]);
  await client.query(
    `INSERT INTO ${qualifyTable('user_context')} SELECT * FROM form_901a_user_context`,
  );
  await client.query('DROP TABLE form_901a_user_context');
}

/** Deletes everything the suite created, owner by owner; safe to run when nothing exists */
async function removeOwners() {
  await removeFixture();
  const ids = [OWNER_ID, OTHER_OWNER_ID];
  await withOwnerClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('corporate_tax_variables')} WHERE owner_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM ${qualifyTable('user_context')} WHERE owner_id = ANY($1)`, [ids]);
    await client.query(
      `DELETE FROM ${qualifyTable('business_users')} WHERE business_id = ANY($1) OR user_id = ANY($2)`,
      [ids, [USER_ID, OTHER_USER_ID, WEAK_USER_ID]],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = ANY($1)`, [ids]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [ids],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [ids]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [ids]);
  });
}

/**
 * The report's business (with its identity, a corporate tax rate for form 6111 and the sort codes)
 * and a second one, plus the memberships: the test user owns both and OWNER_ID is its active
 * (primary, most recently updated) one; the weak user owns OWNER_ID and is only an employee of the
 * other; the other user belongs to the other business alone.
 */
async function createOwners() {
  await removeOwners();
  await withOwnerClient(async client => {
    await createBusiness(client, OWNER_ID, 'Form 901a owner', OWNER_DETAILS);
    await createBusiness(client, OTHER_OWNER_ID, 'Form 901a other owner');
    for (const [userId, businessId, role] of [
      [USER_ID, OTHER_OWNER_ID, 'business_owner'],
      [OTHER_USER_ID, OTHER_OWNER_ID, 'business_owner'],
      [WEAK_USER_ID, OTHER_OWNER_ID, 'employee'],
      [USER_ID, OWNER_ID, 'business_owner'],
      [WEAK_USER_ID, OWNER_ID, 'business_owner'],
    ]) {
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
    // form 6111 needs a corporate tax rate
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, '2000-01-01', 23, 23, $1)`,
      [OWNER_ID],
    );
  });
}

const INSERT_REGIME = /* GraphQL */ `
  mutation Report901aIntegrationRegime($ownerId: UUID, $input: TaxIncentiveRegimeInput!) {
    insertTaxIncentiveRegime(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

const insertRegime = (input: Record<string, unknown>) =>
  execute(INSERT_REGIME, { ownerId: OWNER_ID, input });

const industrialPreferred = {
  regime: 'PREFERRED_ENTERPRISE',
  isIndustrial: true,
  developmentArea: 'AREA_A',
  fromYear: 2015,
  toYear: null,
  electionYear: 2015,
  form908FiledOn: '2015-06-30',
};

const report = (year = YEAR, ownerId: string | null = null) =>
  execute<{ report901a: Report901a }>(REPORT_QUERY, { ownerId, year }).then(
    data => data.report901a,
  );

const profitAndLossRevenue = (year: number) =>
  execute<{ profitAndLossReport: { report: { revenue: { amount: { raw: number } } } } }>(
    PROFIT_AND_LOSS_QUERY,
    { year },
  ).then(data => data.profitAndLossReport.report.revenue.amount.raw);

const row = (result: Report901a, code: string | null) =>
  result.rows.find(item => item.marketCode === code);
const issue = (result: Report901a, code: string) =>
  result.issues.find(item => item.code === code);

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await createOwners();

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
  otherYoga = yogaFor(OTHER_USER_ID);
  weakYoga = yogaFor(WEAK_USER_ID);
});

beforeEach(() => seedFixture());

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwners();
});

describe('report901a', () => {
  it('builds the markets table: Israel, the markets above 5%, other markets, and the total', async () => {
    await insertRegime(industrialPreferred);
    const result = await report();

    expect(result.year).toBe(YEAR);
    expect(result.owner.id).toBe(OWNER_ID);
    expect(result.rows.map(item => [item.kind, item.marketCode, item.revenue.raw])).toEqual([
      // 10,000 + 2,000 of the customer recorded as Israeli
      ['ISRAEL', 'ISR', 12_000],
      ['MARKET', 'USA', 40_000],
      ['MARKET', 'DEU', 30_000],
      // France (4.6%) and Ireland (1.1%) are at most 5% each
      ['OTHER_MARKETS', null, 5000],
    ]);
    expect(result.total.raw).toBe(87_000);
    expect(result.unattributedRevenue.raw).toBe(0);
    // the shares add up to exactly 100
    expect(result.rows.reduce((sum, item) => sum + item.sharePercent, 0)).toBeCloseTo(100, 10);
    expect(row(result, 'USA')?.sharePercent).toBeCloseTo(45.98, 10);
    expect(row(result, 'USA')?.marketName).toBe('ארצות הברית');
    expect(row(result, 'ISR')?.marketName).toBe('ישראל');
    expect(result.issues.filter(item => item.severity === 'ERROR')).toEqual([]);
  });

  it('equals the P&L revenue, with and without unattributed revenue', async () => {
    const [clean, profitAndLoss] = await Promise.all([report(), profitAndLossRevenue(YEAR)]);
    expect(clean.total.raw).toBe(profitAndLoss);

    await seedFixture({ unattributed: true });
    const [withUnattributed, profitAndLossAfter] = await Promise.all([
      report(),
      profitAndLossRevenue(YEAR),
    ]);
    expect(withUnattributed.total.raw).toBe(87_500);
    expect(profitAndLossAfter).toBe(87_500);
  });

  it('returns revenue with no customer separately, in the total, as an error', async () => {
    await seedFixture({ unattributed: true });
    const result = await report();

    expect(result.unattributedRevenue.raw).toBe(500);
    expect(result.total.raw).toBe(87_500);
    expect(issue(result, 'UNATTRIBUTED_REVENUE')?.severity).toBe('ERROR');
    // shares are of the 87,500: the rows leave out the unattributed 0.57%
    const shareSum = result.rows.reduce((sum, item) => sum + item.sharePercent, 0);
    expect(shareSum).toBeCloseTo(99.43, 2);
    // errors come first
    expect(result.issues[0].severity).toBe('ERROR');
  });

  it('is gated by the regimes: required with an industrial preferred enterprise', async () => {
    await insertRegime(industrialPreferred);
    const result = await report();
    expect(result.required).toBe(true);
    expect(issue(result, 'FORM_NOT_REQUIRED')).toBeUndefined();
    expect(result.header).toMatchObject({
      developmentArea: 'AREA_A',
      form908FiledOn: '2015-06-30',
    });
  });

  it('still computes the report, with an INFO issue, when the form is not required', async () => {
    // no regime at all
    const none = await report();
    expect(none.required).toBe(false);
    expect(issue(none, 'FORM_NOT_REQUIRED')?.severity).toBe('INFO');
    expect(issue(none, 'NO_ACTIVE_REGIME')?.severity).toBe('WARNING');
    expect(none.total.raw).toBe(87_000);

    // a regime of another year, and one that is not industrial
    await insertRegime({ ...industrialPreferred, fromYear: 2018, electionYear: null });
    await insertRegime({
      ...industrialPreferred,
      regime: 'APPROVED_ENTERPRISE',
      isIndustrial: false,
      fromYear: 2010,
      toYear: 2020,
      electionYear: null,
    });
    const notIndustrial = await report();
    expect(notIndustrial.required).toBe(false);
    expect(issue(notIndustrial, 'FORM_NOT_REQUIRED')?.severity).toBe('INFO');
    expect(notIndustrial.rows).toHaveLength(4);
  });

  it('applies the population threshold of the year and tests competitiveness', async () => {
    await insertRegime(industrialPreferred);
    const result = await report();

    expect(result.populationThreshold).toBe(Math.round(14_000_000 * 1.014 ** (YEAR - 2012)));
    expect(row(result, 'USA')).toMatchObject({
      meetsPopulationThreshold: true,
      markOnForm: false,
    });
    expect(row(result, 'ISR')).toMatchObject({ meetsPopulationThreshold: false });
    // France (66M) and Ireland (5.3M) share the other markets: not all of them are small
    expect(row(result, null)).toMatchObject({
      population: null,
      meetsPopulationThreshold: null,
      markOnForm: null,
    });
    // the US has 45.98% and nothing is over 75%: both (b) and (c) hold
    expect(result.competitiveness).toMatchObject({
      met: true,
      sectorConditionComputed: false,
      singleMarketCap: {
        met: true,
        marketCode: 'USA',
        sharePercent: 45.98,
        maxSharePercent: 75,
      },
      largeMarket: {
        met: true,
        marketCode: 'USA',
        sharePercent: 45.98,
        requiredSharePercent: 25,
      },
    });
    expect(result.populationSourceYear).toBe(2023);
    expect(result.unattributedSharePercent).toBe(0);
    expect(issue(result, 'COMPETITIVENESS_NOT_MET')).toBeUndefined();
  });

  it('flags a customer recorded as Israeli but invoiced in a foreign currency', async () => {
    const result = await report();

    const warning = issue(result, 'LIKELY_MISCLASSIFIED_ISRAELI_CUSTOMER');
    expect(warning?.severity).toBe('WARNING');
    expect(warning?.message).toContain(customerName('misclassified'));
    expect(warning?.message).toContain('USD');
    // the Israeli customer in shekels is not flagged
    expect(
      result.issues.filter(item => item.code === 'LIKELY_MISCLASSIFIED_ISRAELI_CUSTOMER'),
    ).toHaveLength(1);
  });

  it('reads the activity domain from the form 1214 profile of the year', async () => {
    expect(issue(await report(), 'NO_ACTIVITY_DOMAIN')?.severity).toBe('WARNING');
    expect((await report()).header.activityDomain).toBeNull();

    await withOwnerClient(client =>
      client.query(
        `INSERT INTO ${qualifyTable('report_1214_profiles')} (owner_id, year, company)
         VALUES ($1, $2, $3::jsonb)`,
        [OWNER_ID, YEAR, JSON.stringify({ occupationDescription: 'פיתוח תוכנה' })],
      ),
    );
    const result = await report();
    expect(result.header.activityDomain).toBe('פיתוח תוכנה');
    expect(issue(result, 'NO_ACTIVITY_DOMAIN')).toBeUndefined();
  });

  it('falls back to the line of business of the admin business', async () => {
    // the owners are created once for the suite, so the admin row is restored afterwards
    const setOccupation = (value: string | null) =>
      withOwnerClient(client =>
        client.query(
          `UPDATE ${qualifyTable('businesses_admin')} SET occupation_description = $2 WHERE id = $1`,
          [OWNER_ID, value],
        ),
      );
    await setOccupation('ייצור רכיבים');
    try {
      let result = await report();
      expect(result.header.activityDomain).toBe('ייצור רכיבים');
      expect(issue(result, 'NO_ACTIVITY_DOMAIN')).toBeUndefined();

      // the form 1214 profile of the year still wins
      await withOwnerClient(client =>
        client.query(
          `INSERT INTO ${qualifyTable('report_1214_profiles')} (owner_id, year, company)
           VALUES ($1, $2, $3::jsonb)`,
          [OWNER_ID, YEAR, JSON.stringify({ occupationDescription: 'פיתוח תוכנה' })],
        ),
      );
      result = await report();
      expect(result.header.activityDomain).toBe('פיתוח תוכנה');
    } finally {
      await setOccupation(null);
    }
  });

  it('compares the Israel row with all the domestic revenue of form 6111 for the active business', async () => {
    const active = await report();
    expect(issue(active, 'FORM_6111_CROSS_CHECK_SKIPPED')).toBeUndefined();
    // the comparison ran: form 6111 was computed
    expect(issue(active, 'FORM_6111_CROSS_CHECK_UNAVAILABLE')).toBeUndefined();
    // all 87,000 of the revenue is on code 1010 (sales in Israel), the Israel row has 12,000
    const mismatch = issue(active, 'FORM_6111_DOMESTIC_REVENUE_MISMATCH');
    expect(mismatch?.severity).toBe('WARNING');
    expect(mismatch?.message).toContain('87,000');
    expect(mismatch?.message).toContain('12,000');
  });

  it('skips the form 6111 comparison for a business that is not the active one', async () => {
    const other = await report(YEAR, OTHER_OWNER_ID);
    expect(other.owner.id).toBe(OTHER_OWNER_ID);
    expect(issue(other, 'FORM_6111_CROSS_CHECK_SKIPPED')?.severity).toBe('INFO');
    // the other business has no books
    expect(other.total.raw).toBe(0);
    expect(other.rows.map(item => item.kind)).toEqual(['ISRAEL', 'OTHER_MARKETS']);
    expect(issue(other, 'NO_REVENUE')).toBeDefined();
    expect(other.competitiveness.met).toBeNull();
  });

  it('returns the header from the business, the admin business and the regimes', async () => {
    await insertRegime(industrialPreferred);
    const { header } = await report();
    expect(header).toEqual({
      companyName: OWNER_DETAILS.hebrewName,
      taxFileNumber: OWNER_DETAILS.vatNumber,
      address: 'הרצל 1, תל אביב 6100000',
      activityDomain: null,
      assessingOffice: OWNER_DETAILS.assessingOffice,
      form908FiledOn: '2015-06-30',
      form908Status: 'FILED',
      developmentArea: 'AREA_A',
    });
  });

  it('lets the form 1214 profile override the company name and address', async () => {
    await withOwnerClient(client =>
      client.query(
        `INSERT INTO ${qualifyTable('report_1214_profiles')} (owner_id, year, company)
         VALUES ($1, $2, $3::jsonb)`,
        [
          OWNER_ID,
          YEAR,
          JSON.stringify({ registeredName: 'שם רשום בע"מ', businessAddress: 'דרך בגין 2, תל אביב' }),
        ],
      ),
    );
    const { header } = await report();
    expect(header.companyName).toBe('שם רשום בע"מ');
    expect(header.address).toBe('דרך בגין 2, תל אביב');
  });

  it('reads the header from the regime that makes the form required, not a legacy one', async () => {
    // the legacy regime comes first in regime order, with its own area and 908 date
    await insertRegime({
      regime: 'APPROVED_ENTERPRISE',
      isIndustrial: false,
      developmentArea: 'OTHER',
      fromYear: 2005,
      toYear: null,
      electionYear: 2005,
      form908FiledOn: '2006-01-01',
    });
    await insertRegime(industrialPreferred);
    const mixed = await report();
    expect(mixed.required).toBe(true);
    expect(mixed.header).toMatchObject({
      developmentArea: 'AREA_A',
      form908FiledOn: '2015-06-30',
      form908Status: 'FILED',
    });

    // the preferred regime has no 908 date and no area: the legacy values fill in
    await withOwnerClient(client =>
      client.query(
        `UPDATE ${qualifyTable('tax_incentive_regimes')}
         SET form_908_filed_on = NULL, development_area = NULL
         WHERE owner_id = $1 AND regime = 'PREFERRED_ENTERPRISE'`,
        [OWNER_ID],
      ),
    );
    const fallback = await report();
    expect(fallback.header).toMatchObject({
      developmentArea: 'OTHER',
      form908FiledOn: '2006-01-01',
    });
  });

  it('marks form 908 as missing when an election year applies without a filing date', async () => {
    await insertRegime({ ...industrialPreferred, form908FiledOn: null });
    const result = await report();
    expect(result.header).toMatchObject({ form908FiledOn: null, form908Status: 'MISSING' });
    expect(issue(result, 'NO_FORM_908_DATE')?.severity).toBe('WARNING');

    await removeRegimesAndProfile();
    await insertRegime({ ...industrialPreferred, form908FiledOn: null, electionYear: null });
    const notRequired = await report();
    expect(notRequired.header.form908Status).toBe('NOT_REQUIRED');
    expect(issue(notRequired, 'NO_FORM_908_DATE')).toBeUndefined();
  });

  it("forbids a business outside the caller's read scope", async () => {
    const json = await executeRaw<{ report901a: Report901a }>(
      REPORT_QUERY,
      { ownerId: OWNER_ID, year: YEAR },
      otherYoga,
    );
    expect(json.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(json.data?.report901a ?? null).toBeNull();
  });

  it('forbids a role that is not allowed in the requested business', async () => {
    // an employee of the other business (while business_owner of the active one)
    const json = await executeRaw(REPORT_QUERY, { ownerId: OTHER_OWNER_ID, year: YEAR }, weakYoga);
    expect(json.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    expect(json.errors?.[0]?.message).toContain('role');
    // while the same user reads the active business
    const own = await executeRaw<{ report901a: Report901a }>(
      REPORT_QUERY,
      { ownerId: OWNER_ID, year: YEAR },
      weakYoga,
    );
    expect(own.errors).toBeUndefined();
  });

  it('rejects a year before the regime existed or in the future', async () => {
    for (const year of [2010, 2999]) {
      const json = await executeRaw(REPORT_QUERY, { ownerId: null, year });
      expect(json.errors?.[0].message).toContain('Invalid year');
    }
  });
});
