import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The annual tax computation for a business other than the active one (#5207), through the real
 * `shaam6111`, `report901a` and `taxReport` queries with dev-bypass identities.
 *
 * One user is a member of two businesses, so both are in the request's read scope; ALPHA is the
 * user's active business. The two differ in every setting the tax computation reads from the
 * database here:
 *
 * - ALPHA: the regular tax rate (23%), non-deductible gifts of 3,000 on its own gifts category,
 *   revenue 200,000.
 * - BETA: a reduced tax rate (7.5%, regular 23%), gifts of 500 on its own gifts category, a
 *   reserve of 700 on its own reserves sort code (948, which is an ordinary expense sort code in ALPHA), revenue 50,000.
 *
 * A second user belongs to BETA alone: what that user gets for BETA (BETA is then the active
 * business) is what the first user must get for BETA while ALPHA is active.
 *
 * All in 2016, a year no other suite writes to. The ids and amounts are made up.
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
                throw new Error(`${String(key)} is stubbed in the annual tax owner scope test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const YEAR = 2016;
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const ALPHA = makeUUID('business', 'annual-tax-scope-alpha');
const BETA = makeUUID('business', 'annual-tax-scope-beta');
type Owner = typeof ALPHA | typeof BETA;
const OWNERS: Owner[] = [ALPHA, BETA];
const label = (owner: Owner) => (owner === ALPHA ? 'alpha' : 'beta');

/** Member of both businesses; ALPHA is the active (primary) one */
const BOTH_USER_ID = makeUUID('user', 'annual-tax-scope-both');
/** Member of BETA alone, so BETA is the active business */
const BETA_USER_ID = makeUUID('user', 'annual-tax-scope-beta-only');
const USERS = [BOTH_USER_ID, BETA_USER_ID];

/** Valid company numbers (51…, check digit included) */
const VAT_NUMBERS: Record<Owner, string> = { [ALPHA]: '516123452', [BETA]: '514000009' };
const TAX_RATES: Record<Owner, number> = { [ALPHA]: 23, [BETA]: 7.5 };

const ENTITY_NAMES = ['bank', 'revenue', 'gifts', 'reserve'] as const;
type EntityName = (typeof ENTITY_NAMES)[number];
const entityId = (owner: Owner, name: EntityName) =>
  makeUUID('tax-category', `annual-tax-scope-${label(owner)}-${name}`);
const chargeId = (owner: Owner) => makeUUID('charge', `annual-tax-scope-${label(owner)}`);

const RESERVES_SORT_CODE = 948;
/** The sort code and IRS code of each entity; 810 is revenue, 940 and 948 are G&A */
const ENTITY_CODES: Record<EntityName, { sortCode: number; irsCode: number }> = {
  bank: { sortCode: 9101, irsCode: 7110 },
  revenue: { sortCode: 810, irsCode: 1010 },
  gifts: { sortCode: 940, irsCode: 3625 },
  reserve: { sortCode: RESERVES_SORT_CODE, irsCode: 3590 },
};

const LEDGER: Record<Owner, Array<[debit: EntityName, credit: EntityName, amount: number]>> = {
  [ALPHA]: [
    ['bank', 'revenue', 200_000],
    ['gifts', 'bank', 3000],
  ],
  [BETA]: [
    ['bank', 'revenue', 50_000],
    ['gifts', 'bank', 500],
    ['reserve', 'bank', 700],
  ],
};

const SHAAM_6111_QUERY = /* GraphQL */ `
  query AnnualTaxScope6111($year: Int!, $businessId: UUID) {
    shaam6111(year: $year, businessId: $businessId) {
      year
      business {
        id
      }
      data {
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
        issues {
          severity
          message
          path
        }
      }
    }
  }
`;

const REPORT_901A_QUERY = /* GraphQL */ `
  query AnnualTaxScope901a($year: Int!, $ownerId: UUID) {
    report901a(year: $year, ownerId: $ownerId) {
      owner {
        id
      }
      total {
        raw
      }
      issues {
        code
        message
      }
    }
  }
`;

const TAX_REPORT_QUERY = /* GraphQL */ `
  query AnnualTaxScopeTaxReport($year: Int!) {
    taxReport(reportYear: $year, referenceYears: []) {
      report {
        taxableIncome {
          raw
        }
        taxRate
        untaxableGifts {
          amount {
            raw
          }
        }
        reserves {
          amount {
            raw
          }
        }
        annualTaxExpense {
          raw
        }
      }
    }
  }
`;

type Entry = { code: number; amount: number };
type Shaam6111 = {
  year: number;
  business: { id: string };
  data: { profitAndLoss: Entry[]; taxAdjustment: Entry[]; balanceSheet: Entry[] };
  validation: { issues: Array<{ severity: string; message: string; path: string | null }> };
};
type Report901a = {
  owner: { id: string };
  total: { raw: number };
  issues: Array<{ code: string; message: string }>;
};
type TaxReport = {
  taxableIncome: { raw: number };
  taxRate: number;
  untaxableGifts: { amount: { raw: number } };
  reserves: { amount: { raw: number } };
  annualTaxExpense: { raw: number };
};

type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

let db: TestDatabase;
/** The user of both businesses, with ALPHA active */
let yoga: Yoga;
/** The user of BETA alone */
let betaYoga: Yoga;

async function execute<T>(server: Yoga, query: string, variables: Record<string, unknown>) {
  const response = await server.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json()) as { data?: T; errors?: Array<{ message: string }> };
  expect(json.errors).toBeUndefined();
  return json.data!;
}

const shaam6111 = (server: Yoga, businessId: string | null) =>
  execute<{ shaam6111: Shaam6111 }>(server, SHAAM_6111_QUERY, { year: YEAR, businessId }).then(
    data => data.shaam6111,
  );

const report901a = (server: Yoga, ownerId: string | null) =>
  execute<{ report901a: Report901a }>(server, REPORT_901A_QUERY, { year: YEAR, ownerId }).then(
    data => data.report901a,
  );

const taxReport = (server: Yoga) =>
  execute<{ taxReport: { report: TaxReport } }>(server, TAX_REPORT_QUERY, { year: YEAR }).then(
    data => data.taxReport.report,
  );

const amountOf = (entries: Entry[], code: number) =>
  entries.find(entry => entry.code === code)?.amount;

const taxRateIssues = (report: Shaam6111) =>
  report.validation.issues.filter(issue => issue.path === 'taxAdjustment.taxRate');

async function withOwnerClient<T>(owner: Owner, fn: (client: PoolClient) => Promise<T>) {
  const client = await db.getPool().connect();
  try {
    await client.query("SELECT set_config('app.current_business_id', $1, false)", [owner]);
    return await fn(client);
  } finally {
    client.release();
  }
}

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeOwners() {
  for (const owner of OWNERS) {
    await withOwnerClient(owner, async client => {
      const entityIds = ENTITY_NAMES.map(name => entityId(owner, name));
      await client.query(`DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = $1`, [
        owner,
      ]);
      await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = $1`, [owner]);
      await client.query(
        `DELETE FROM ${qualifyTable('corporate_tax_variables')} WHERE owner_id = $1`,
        [owner],
      );
      await client.query(
        `DELETE FROM ${qualifyTable('business_users')} WHERE business_id = $1 OR user_id = ANY($2)`,
        [owner, USERS],
      );
      await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [owner]);
      await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE id = ANY($1)`, [
        entityIds,
      ]);
      await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
        entityIds,
      ]);
      await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = $1`, [owner]);
      await client.query(
        `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
        [owner],
      );
      await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [owner]);
      await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
        owner,
      ]);
    });
  }
}

/**
 * A business with books of its own: the business, its sort codes and entities, an admin context
 * copied from the seeded admin's but with its own untaxable gifts category, its corporate tax
 * rate and its ledger.
 */
async function createOwner(owner: Owner) {
  await withOwnerClient(owner, async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, $2, 'business', NULL)`,
      [owner, `Annual tax scope ${label(owner)}`],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number)
       VALUES ($1, 'ISR', $1, $2)`,
      [owner, VAT_NUMBERS[owner]],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [owner],
    );
    for (const name of ENTITY_NAMES) {
      const { sortCode, irsCode } = ENTITY_CODES[name];
      // only BETA treats 948 as reserves; in ALPHA the same key is an ordinary sort code
      const taxTreatment = sortCode === RESERVES_SORT_CODE && owner === BETA ? 'RESERVES' : null;
      await client.query(
        `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id, tax_treatment)
         VALUES ($1, $2, $3, $4)`,
        [sortCode, `Annual tax scope ${name}`, owner, taxTreatment],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code, irs_code)
         VALUES ($1, $2, 'tax_category', $3, $4, $5)`,
        [entityId(owner, name), `Annual tax scope ${label(owner)} ${name}`, owner, sortCode, irsCode],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
        [entityId(owner, name), owner],
      );
    }
    await copyAdminContext(client, SEEDED_ADMIN_ID, owner, {
      untaxable_gifts_tax_category_id: entityId(owner, 'gifts'),
    });
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, '2000-01-01', $2, 23, $1)`,
      [owner, TAX_RATES[owner]],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description) VALUES ($1, $2, $3)`,
      [chargeId(owner), owner, 'Annual tax scope books'],
    );
    for (const [debit, credit, amount] of LEDGER[owner]) {
      await client.query(
        `INSERT INTO ${qualifyTable('ledger_records')}
           (owner_id, charge_id, debit_entity1, debit_local_amount1, credit_entity1,
            credit_local_amount1, currency, invoice_date, value_date)
         VALUES ($1, $2, $3, $4, $5, $4, 'ILS', $6, $6)`,
        [owner, chargeId(owner), entityId(owner, debit), amount, entityId(owner, credit), `${YEAR}-06-30`],
      );
    }
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwners();
  await createOwner(ALPHA);
  await createOwner(BETA);
  await withOwnerClient(ALPHA, async client => {
    for (const [userId, businessId] of [
      [BOTH_USER_ID, BETA],
      [BETA_USER_ID, BETA],
      [BOTH_USER_ID, ALPHA],
    ]) {
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, 'business_owner')`,
        [userId, businessId],
      );
    }
    // the primary membership is the most recently updated one
    await client.query(
      `UPDATE ${qualifyTable('business_users')} SET updated_at = now() + interval '1 minute'
       WHERE user_id = $1 AND business_id = $2`,
      [BOTH_USER_ID, ALPHA],
    );
  });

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
  yoga = yogaFor(BOTH_USER_ID);
  betaYoga = yogaFor(BETA_USER_ID);
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeOwners();
});

describe('the annual tax computation for a business other than the active one', () => {
  it('has ALPHA as the active business of the user of both', async () => {
    const report = await shaam6111(yoga, null);
    expect(report.business.id).toBe(ALPHA);
  });

  it("computes the 6111 of the other business from that business's own settings", async () => {
    const report = await shaam6111(yoga, BETA);

    expect(report.business.id).toBe(BETA);
    expect(amountOf(report.data.profitAndLoss, 1010)).toBe(50_000);
    // 50,000 − 500 − 700
    expect(amountOf(report.data.taxAdjustment, 100)).toBe(48_800);
    // BETA's own gifts category (500), never ALPHA's 3,000
    expect(amountOf(report.data.taxAdjustment, 190)).toBe(500);
    // 48,800 + the gifts + the reserve, which only BETA's sort codes treat as one
    expect(amountOf(report.data.taxAdjustment, 400)).toBe(50_000);
    // BETA's tax rate was read, and checked: a reduced rate with no tax incentive regime
    const rateIssues = taxRateIssues(report);
    expect(rateIssues.map(issue => issue.severity)).toEqual(['WARNING']);
    expect(rateIssues[0].message).toContain('7.5%');
  });

  it('gives the same 6111 as when that business is the active one', async () => {
    const [whileAlphaIsActive, whileBetaIsActive] = await Promise.all([
      shaam6111(yoga, BETA),
      shaam6111(betaYoga, null),
    ]);

    expect(whileBetaIsActive.business.id).toBe(BETA);
    expect(whileAlphaIsActive).toEqual(whileBetaIsActive);
  });

  it("matches that business's own tax report, taken while it is the active one", async () => {
    const [report, betaTaxReport] = await Promise.all([shaam6111(yoga, BETA), taxReport(betaYoga)]);

    expect(betaTaxReport.taxRate).toBe(0.075);
    expect(Math.abs(betaTaxReport.untaxableGifts.amount.raw)).toBe(500);
    expect(Math.abs(betaTaxReport.reserves.amount.raw)).toBe(700);
    expect(amountOf(report.data.taxAdjustment, 500)).toBe(
      Math.round(betaTaxReport.taxableIncome.raw),
    );
  });

  it("compares the form 901a of the other business with that business's own 6111", async () => {
    const [whileAlphaIsActive, whileBetaIsActive] = await Promise.all([
      report901a(yoga, BETA),
      report901a(betaYoga, null),
    ]);

    expect(whileAlphaIsActive.owner.id).toBe(BETA);
    expect(whileAlphaIsActive.total.raw).toBe(50_000);
    // no customer is recorded, so the Israel row is 0; the 6111 side is BETA's revenue (50,000),
    // never ALPHA's 200,000
    const mismatch = whileAlphaIsActive.issues.find(
      issue => issue.code === 'FORM_6111_DOMESTIC_REVENUE_MISMATCH',
    );
    expect(mismatch?.message).toContain('50,000');
    expect(mismatch?.message).not.toContain('200,000');
    expect(whileAlphaIsActive).toEqual(whileBetaIsActive);
  });

  it("leaves the active business's 6111 and tax report on its own data", async () => {
    const [report, alphaTaxReport] = await Promise.all([shaam6111(yoga, ALPHA), taxReport(yoga)]);

    expect(report.business.id).toBe(ALPHA);
    expect(amountOf(report.data.profitAndLoss, 1010)).toBe(200_000);
    expect(amountOf(report.data.taxAdjustment, 100)).toBe(197_000);
    expect(amountOf(report.data.taxAdjustment, 190)).toBe(3000);
    expect(amountOf(report.data.taxAdjustment, 400)).toBe(200_000);
    // the regular rate and no regime: nothing to flag
    expect(taxRateIssues(report)).toEqual([]);

    expect(alphaTaxReport.taxRate).toBe(0.23);
    expect(Math.abs(alphaTaxReport.untaxableGifts.amount.raw)).toBe(3000);
    expect(alphaTaxReport.reserves.amount.raw).toBe(0);
    expect(alphaTaxReport.taxableIncome.raw).toBe(200_000);
    expect(alphaTaxReport.annualTaxExpense.raw).toBe(46_000);
    expect(amountOf(report.data.taxAdjustment, 500)).toBe(200_000);
  });
});
