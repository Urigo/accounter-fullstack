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

const ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'form-901a-user');
/** A second business of the same user, which is not the active one */
const OTHER_OWNER_ID = makeUUID('business', 'form-901a-other-owner');
const YEAR = 2017;

const id = (name: string) => makeUUID('form-901a-test', name);

const SORT_CODES = [
  { key: 810, name: 'Revenue' },
  { key: 9202, name: 'Form 901a test: banks' },
];

const CATEGORIES = {
  revenue: { sortCode: 810 },
  bank: { sortCode: 9202 },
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
        developmentArea
      }
      rows {
        kind
        countryCode
        countryName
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
      populationThreshold
      competitiveness {
        met
        marketCode
        marketName
        share
        requiredSharePercent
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
    developmentArea: string | null;
  };
  rows: Array<{
    kind: 'ISRAEL' | 'MARKET' | 'OTHER_MARKETS';
    countryCode: string | null;
    countryName: string | null;
    revenue: { raw: number };
    sharePercent: number;
    population: number | null;
    meetsPopulationThreshold: boolean | null;
    markOnForm: boolean | null;
  }>;
  total: { raw: number };
  unattributedRevenue: { raw: number };
  populationThreshold: number;
  competitiveness: {
    met: boolean;
    marketCode: string | null;
    marketName: string | null;
    share: number | null;
    requiredSharePercent: number;
  };
  issues: Array<{ code: string; severity: 'ERROR' | 'WARNING' | 'INFO'; message: string }>;
};
type GraphQLResponse<T> = {
  data?: T | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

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

async function withAdminClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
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
      ADMIN_ID,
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
  await withAdminClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('tax_incentive_regimes')} WHERE owner_id = $1`, [
      ADMIN_ID,
    ]);
    await client.query(
      `DELETE FROM ${qualifyTable('report_1214_profiles')} WHERE owner_id = $1 AND year = $2`,
      [ADMIN_ID, YEAR],
    );
  });
}

async function removeFixture() {
  await removeRegimesAndProfile();
  await withAdminClient(async client => {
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
        [id(name), `Form 901a test ${name}`, ADMIN_ID, sortCode],
      );
    }
    for (const [name, { country }] of Object.entries(CUSTOMERS)) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'business', $3)`,
        [id(name), customerName(name), ADMIN_ID],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, owner_id, country) VALUES ($1, $2, $3)`,
        [id(name), ADMIN_ID, country],
      );
    }
    for (const chargeId of Object.values(CHARGES)) {
      await client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
        [chargeId, ADMIN_ID, 'form 901a test'],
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

/** A second business of the user with an admin context (a copy of the active one's) of its own */
async function createOtherOwner() {
  await withAdminClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Form 901a other owner', 'business', NULL) ON CONFLICT (id) DO NOTHING`,
      [OTHER_OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)
       ON CONFLICT (id) DO NOTHING`,
      [OTHER_OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OTHER_OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)
       ON CONFLICT DO NOTHING`,
      [OTHER_OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner') ON CONFLICT DO NOTHING`,
      [USER_ID, OTHER_OWNER_ID],
    );
    // the primary membership is the most recently updated one: keep the seeded admin the active
    // business, so the other one is not
    await client.query(
      `UPDATE ${qualifyTable('business_users')} SET updated_at = now() + interval '1 minute'
       WHERE user_id = $1 AND business_id = $2`,
      [USER_ID, ADMIN_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('user_context')} WHERE owner_id = $1`, [
      OTHER_OWNER_ID,
    ]);
    await client.query(
      `CREATE TEMP TABLE form_901a_user_context AS
         SELECT * FROM ${qualifyTable('user_context')} WHERE owner_id = $1`,
      [ADMIN_ID],
    );
    await client.query('UPDATE form_901a_user_context SET owner_id = $1', [OTHER_OWNER_ID]);
    await client.query(
      `INSERT INTO ${qualifyTable('user_context')} SELECT * FROM form_901a_user_context`,
    );
    await client.query('DROP TABLE form_901a_user_context');
  });
}

async function removeOtherOwner() {
  await withAdminClient(async client => {
    await client.query(`DELETE FROM ${qualifyTable('user_context')} WHERE owner_id = $1`, [
      OTHER_OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE business_id = $1`, [
      OTHER_OWNER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [
      OTHER_OWNER_ID,
    ]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OTHER_OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OTHER_OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OTHER_OWNER_ID,
    ]);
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
  execute(INSERT_REGIME, { ownerId: ADMIN_ID, input });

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
  result.rows.find(item => item.countryCode === code);
const issue = (result: Report901a, code: string) =>
  result.issues.find(item => item.code === code);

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

beforeEach(() => seedFixture());

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeFixture();
  await removeOtherOwner();
  await withAdminClient(client =>
    client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER_ID]),
  );
});

describe('report901a', () => {
  it('builds the markets table: Israel, the markets above 5%, other markets, and the total', async () => {
    await insertRegime(industrialPreferred);
    const result = await report();

    expect(result.year).toBe(YEAR);
    expect(result.owner.id).toBe(ADMIN_ID);
    expect(result.rows.map(item => [item.kind, item.countryCode, item.revenue.raw])).toEqual([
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
    expect(row(result, 'USA')?.countryName).toEqual(expect.any(String));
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
    expect(row(result, null)).toMatchObject({ population: null, meetsPopulationThreshold: null });
    expect(result.competitiveness).toMatchObject({
      met: true,
      marketCode: 'USA',
      requiredSharePercent: 25,
    });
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

    await withAdminClient(client =>
      client.query(
        `INSERT INTO ${qualifyTable('report_1214_profiles')} (owner_id, year, company)
         VALUES ($1, $2, $3::jsonb)`,
        [ADMIN_ID, YEAR, JSON.stringify({ occupationDescription: 'פיתוח תוכנה' })],
      ),
    );
    const result = await report();
    expect(result.header.activityDomain).toBe('פיתוח תוכנה');
    expect(issue(result, 'NO_ACTIVITY_DOMAIN')).toBeUndefined();
  });

  it('compares the Israel row with form 6111 for the active business only', async () => {
    const active = await report();
    expect(issue(active, 'FORM_6111_CROSS_CHECK_SKIPPED')).toBeUndefined();

    await createOtherOwner();
    const other = await report(YEAR, OTHER_OWNER_ID);
    expect(other.owner.id).toBe(OTHER_OWNER_ID);
    expect(issue(other, 'FORM_6111_CROSS_CHECK_SKIPPED')?.severity).toBe('INFO');
    // the other business has no books
    expect(other.total.raw).toBe(0);
    expect(other.rows.map(item => item.kind)).toEqual(['ISRAEL', 'OTHER_MARKETS']);
    expect(issue(other, 'NO_REVENUE')).toBeDefined();
  });

  it('rejects a year before the regime existed or in the future', async () => {
    for (const year of [2010, 2999]) {
      const json = await executeRaw(REPORT_QUERY, { ownerId: null, year });
      expect(json.errors?.[0].message).toContain('Invalid year');
    }
  });
});
