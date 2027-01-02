import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import type { AdminContextProvider } from '../modules/admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../modules/app-providers/db.provider.js';
import type { TenantAwareDBClient } from '../modules/app-providers/tenant-db-client.js';
import { DepreciationProvider } from '../modules/depreciation/providers/depreciation.provider.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * The annual tax computation for a business other than the active one (#5207), through the real
 * `shaam6111`, `report901a`, `report1214`, `report973` and `taxReport` queries with dev-bypass identities.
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
 *
 * A later block gives BETA one business trip paid in US dollars, in 2024 (forms 973 and 1214 do not cover
 * 2016), and makes the US dollar ALPHA's local currency: BETA's excess trip expenses must be
 * converted with BETA's currencies (shekels) in every report. The next one does the same with an asset
 * bought in US dollars, and the last one takes ALPHA's admin context away.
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

/** The year of BETA's business trip: BETA's revenue in it, and the trip itself */
const TRIP_YEAR = 2024;
const TRIP_YEAR_REVENUE = 60_000;
const TRIP_ID = makeUUID('business-trip', 'annual-tax-scope-trip');
const TRIP_EXPENSE_ID = makeUUID('business-trip', 'annual-tax-scope-trip-expense');
/** The date of the global rows (ILS per USD, trip expense limits) the trip is computed with */
const TRIP_RATES_DATE = `${TRIP_YEAR}-05-31`;
/**
 * The excess of the trip, in shekels: 1,000 USD of travel and subsistence at 4 ILS per USD, less
 * the 200 USD (800 ILS) allowed for its two days
 */
const TRIP_EXCESS = 3200;

/**
 * BETA's second trip, the year after: two nights of accommodation for 600 USD, of which 200 USD (100
 * a night) are allowed, and an economy flight for 500 USD, which is allowed in full. At 4 ILS per
 * USD, 1,600 ILS are in excess.
 */
const SECOND_TRIP_YEAR = 2025;
const SECOND_TRIP_ID = makeUUID('business-trip', 'annual-tax-scope-second-trip');
const SECOND_TRIP_EXCESS = 1600;
/**
 * Each trip has global rows of its own, from the day before it, so that no rate that another test
 * file stores meanwhile is closer
 */
const TRIP_RATES_DATES = [TRIP_RATES_DATE, `${SECOND_TRIP_YEAR}-05-31`];

/**
 * BETA's asset: 1,000 USD, activated in 2024 at 4 ILS per USD (4,000 ILS) with no local cost set.
 * 1,500 ILS of its cost was sold on the last day of 2024, so 2,500 ILS depreciate at 10% in 2025.
 * The sold cost is more than 1,000: compared without a conversion, the asset would look closed.
 */
const ASSET_YEAR = 2025;
const ASSET_ID = makeUUID('depreciation', 'annual-tax-scope-asset');
const ASSET_YEAR_COST = 2500;
const ASSET_YEAR_DEPRECIATION = 250;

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
        businessTripsExcessExpensesAmount {
          raw
        }
        annualTaxExpense {
          raw
        }
      }
    }
  }
`;

const REPORT_1214_QUERY = /* GraphQL */ `
  query AnnualTaxScope1214($year: Int!, $ownerId: UUID) {
    report1214(year: $year, ownerId: $ownerId) {
      owner {
        id
      }
      amounts {
        code
        amount
        source
        computedAmount
      }
      validation {
        errors {
          ruleId
          message
        }
        warnings {
          ruleId
          message
        }
      }
    }
  }
`;

const REPORT_973_QUERY = /* GraphQL */ `
  query AnnualTaxScope973($year: Int!, $ownerId: UUID) {
    report973(year: $year, ownerId: $ownerId) {
      owner {
        id
      }
      booksStatus
      partF {
        cells {
          cellId
          numberValue
        }
        grandTotal
      }
      reconciliation {
        booksTotal
        formTotal
        withinTolerance
      }
      issues {
        ruleId
        message
      }
    }
  }
`;

const DEPRECIATION_REPORT_QUERY = /* GraphQL */ `
  query AnnualTaxScopeDepreciation($year: Int!) {
    depreciationReport(filters: { year: $year }) {
      summary {
        totalDepreciableCosts
        reportYearClaimedDepreciation
      }
      form1342 {
        totalYearDepreciation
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
type Report1214 = {
  owner: { id: string };
  amounts: Array<{
    code: string;
    amount: number;
    source: string;
    computedAmount: number | null;
  }>;
  validation: Record<'errors' | 'warnings', Array<{ ruleId: string; message: string }>>;
};
type Report973 = {
  owner: { id: string };
  booksStatus: string;
  partF: {
    cells: Array<{ cellId: string; numberValue: number | null }>;
    grandTotal: number | null;
  };
  reconciliation: { booksTotal: number; formTotal: number; withinTolerance: boolean } | null;
  issues: Array<{ ruleId: string; message: string }>;
};
type TaxReport = {
  taxableIncome: { raw: number };
  taxRate: number;
  untaxableGifts: { amount: { raw: number } };
  reserves: { amount: { raw: number } };
  businessTripsExcessExpensesAmount: { raw: number };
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
  if (json.errors) {
    throw new Error(json.errors.map(({ message }) => message).join('\n'));
  }
  return json.data!;
}

const shaam6111 = (server: Yoga, businessId: string | null, year = YEAR) =>
  execute<{ shaam6111: Shaam6111 }>(server, SHAAM_6111_QUERY, { year, businessId }).then(
    data => data.shaam6111,
  );

const report901a = (server: Yoga, ownerId: string | null) =>
  execute<{ report901a: Report901a }>(server, REPORT_901A_QUERY, { year: YEAR, ownerId }).then(
    data => data.report901a,
  );

const report1214 = (server: Yoga, ownerId: string | null, year: number) =>
  execute<{ report1214: Report1214 }>(server, REPORT_1214_QUERY, { year, ownerId }).then(
    data => data.report1214,
  );

const report973 = (server: Yoga, ownerId: string | null, year: number) =>
  execute<{ report973: Report973 }>(server, REPORT_973_QUERY, { year, ownerId }).then(
    data => data.report973,
  );

const depreciationReport = (server: Yoga, year: number) =>
  execute<{
    depreciationReport: {
      summary: { totalDepreciableCosts: number; reportYearClaimedDepreciation: number };
      form1342: { totalYearDepreciation: number };
    };
  }>(server, DEPRECIATION_REPORT_QUERY, { year }).then(data => data.depreciationReport);

const taxReport = (server: Yoga, year = YEAR) =>
  execute<{ taxReport: { report: TaxReport } }>(server, TAX_REPORT_QUERY, { year }).then(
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
      for (const table of [
        'depreciation_disposals',
        'depreciation',
        'business_trips_employee_payments',
        'business_trips_transactions_flights',
        'business_trips_transactions_accommodations',
        'business_trips_transactions_tns',
        'business_trips_transactions',
        'business_trips_attendees',
        'business_trips',
        'tax_incentive_regimes',
      ]) {
        await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [owner]);
      }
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
        [
          entityId(owner, name),
          `Annual tax scope ${label(owner)} ${name}`,
          owner,
          sortCode,
          irsCode,
        ],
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
        [
          owner,
          chargeId(owner),
          entityId(owner, debit),
          amount,
          entityId(owner, credit),
          `${YEAR}-06-30`,
        ],
      );
    }
  });
}

/** Removes the rows of `insertTripRates`; safe to run when there are none */
async function removeTripRates(client: PoolClient) {
  await client.query(
    `DELETE FROM ${qualifyTable('exchange_rates')} WHERE exchange_date = ANY($1::DATE[])`,
    [TRIP_RATES_DATES],
  );
  await client.query(
    `DELETE FROM ${qualifyTable('business_trips_tax_variables')} WHERE date = ANY($1::DATE[])`,
    [TRIP_RATES_DATES],
  );
}

/** The global rows the business trip and the asset are computed with, replacing any left over */
async function insertTripRates(client: PoolClient) {
  await removeTripRates(client);
  await client.query(
    `INSERT INTO ${qualifyTable('exchange_rates')} (exchange_date, usd)
       SELECT date, 4 FROM UNNEST($1::DATE[]) AS date`,
    [TRIP_RATES_DATES],
  );
  await client.query(
    `INSERT INTO ${qualifyTable('business_trips_tax_variables')}
         (date, max_accommodation_per_night_first_7_nights,
          max_accommodation_per_night_nights_8_to_90, max_car_rental_per_day,
          max_tns_with_accommodation, max_tns_without_accommodation)
       SELECT date, 100, 100, 50, 60, 100 FROM UNNEST($1::DATE[]) AS date`,
    [TRIP_RATES_DATES],
  );
}

/**
 * BETA's books of `TRIP_YEAR`: its revenue, a preferred enterprise regime (so that it files form
 * 973), and a two-day trip whose only expense is 1,000 USD an employee paid.
 */
async function createTripYear() {
  await withOwnerClient(BETA, async client => {
    await insertTripRates(client);
    await client.query(
      `INSERT INTO ${qualifyTable('tax_incentive_regimes')}
         (owner_id, regime, is_industrial, development_area, from_year, to_year)
       VALUES ($1, 'PREFERRED_ENTERPRISE', true, 'AREA_A', $2, $2)`,
      [BETA, TRIP_YEAR],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, debit_entity1, debit_local_amount1, credit_entity1,
          credit_local_amount1, currency, invoice_date, value_date)
       VALUES ($1, $2, $3, $4, $5, $4, 'ILS', $6, $6)`,
      [
        BETA,
        chargeId(BETA),
        entityId(BETA, 'bank'),
        TRIP_YEAR_REVENUE,
        entityId(BETA, 'revenue'),
        `${TRIP_YEAR}-06-30`,
      ],
    );

    await client.query(
      `INSERT INTO ${qualifyTable('business_trips')} (id, name, owner_id, destination)
       VALUES ($1, 'Annual tax scope trip', $2, 'USA')`,
      [TRIP_ID, BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_attendees')}
         (business_trip_id, attendee_business_id, arrival, departure, owner_id)
       VALUES ($1, $2, $3, $4, $2)`,
      [TRIP_ID, BETA, `${TRIP_YEAR}-06-01`, `${TRIP_YEAR}-06-02`],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_transactions')}
         (id, business_trip_id, category, owner_id)
       VALUES ($1, $2, 'TRAVEL_AND_SUBSISTENCE', $3)`,
      [TRIP_EXPENSE_ID, TRIP_ID, BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_transactions_tns')} (id, owner_id)
       VALUES ($1, $2)`,
      [TRIP_EXPENSE_ID, BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_employee_payments')}
         (id, charge_id, date, value_date, amount, currency, employee_business_id, owner_id)
       VALUES ($1, $2, $3, $3, 1000, 'USD', $4, $4)`,
      [TRIP_EXPENSE_ID, chargeId(BETA), `${TRIP_YEAR}-06-02`, BETA],
    );
  });
}

/** BETA's asset, and no depreciation expense category, so that line 120 is the assets' depreciation */
async function createAsset() {
  await withOwnerClient(BETA, async client => {
    await insertTripRates(client);
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')}
       SET rnd_depreciation_expenses_tax_category_id = NULL,
           gnm_depreciation_expenses_tax_category_id = NULL,
           marketing_depreciation_expenses_tax_category_id = NULL
       WHERE id = $1`,
      [BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('depreciation')}
         (id, charge_id, amount, currency, activation_date, type, category, owner_id)
       SELECT $1, $2, 1000, 'USD', $3, 'GENERAL_AND_MANAGEMENT', id, $4
       FROM ${qualifyTable('depreciation_categories')}
       WHERE is_system AND percentage = 10
       ORDER BY id
       LIMIT 1`,
      [ASSET_ID, chargeId(BETA), TRIP_RATES_DATE, BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('depreciation_disposals')}
         (owner_id, depreciation_id, type, disposal_date, disposed_cost, proceeds)
       VALUES ($1, $2, 'SALE', $3, 1500, 0)`,
      [BETA, ASSET_ID, `${ASSET_YEAR - 1}-12-31`],
    );
  });
}

async function createSecondTrip() {
  const flightId = makeUUID('business-trip', 'annual-tax-scope-flight');
  const accommodationId = makeUUID('business-trip', 'annual-tax-scope-accommodation');
  await withOwnerClient(BETA, async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips')} (id, name, owner_id, destination)
       VALUES ($1, 'Annual tax scope second trip', $2, 'USA')`,
      [SECOND_TRIP_ID, BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_attendees')}
         (business_trip_id, attendee_business_id, arrival, departure, owner_id)
       VALUES ($1, $2, $3, $4, $2)`,
      [SECOND_TRIP_ID, BETA, `${SECOND_TRIP_YEAR}-06-01`, `${SECOND_TRIP_YEAR}-06-03`],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_transactions')}
         (id, business_trip_id, category, owner_id)
       VALUES ($1, $3, 'FLIGHT', $4), ($2, $3, 'ACCOMMODATION', $4)`,
      [flightId, accommodationId, SECOND_TRIP_ID, BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_transactions_flights')}
         (id, class, attendees, owner_id)
       VALUES ($1, 'ECONOMY', ARRAY[$2::uuid], $2)`,
      [flightId, BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_transactions_accommodations')}
         (id, country, nights_count, attendees_stay, owner_id)
       VALUES ($1, 'USA', 2, ARRAY[$2::jsonb], $3)`,
      [accommodationId, JSON.stringify({ attendeeId: BETA, nightsCount: 2 }), BETA],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('business_trips_employee_payments')}
         (id, charge_id, date, value_date, amount, currency, employee_business_id, owner_id)
       VALUES ($1, $3, $4, $4, 500, 'USD', $5, $5), ($2, $3, $4, $4, 600, 'USD', $5, $5)`,
      [flightId, accommodationId, chargeId(BETA), `${SECOND_TRIP_YEAR}-06-03`, BETA],
    );
  });
}

const setLocalCurrency = (owner: Owner, currency: string) =>
  withOwnerClient(owner, client =>
    client.query(
      `UPDATE ${qualifyTable('businesses_admin')} SET default_local_currency = $2 WHERE id = $1`,
      [owner, currency],
    ),
  );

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

  describe('with a trip paid in dollars, while the active business keeps its books in dollars', () => {
    const TAXABLE_INCOME = TRIP_YEAR_REVENUE + TRIP_EXCESS;

    beforeAll(async () => {
      await createTripYear();
      await createSecondTrip();
      await setLocalCurrency(ALPHA, 'USD');
    });

    afterAll(async () => {
      await setLocalCurrency(ALPHA, 'ILS');
      await withOwnerClient(BETA, removeTripRates);
    });

    it("adds the trip's excess back in shekels in that business's own tax report", async () => {
      const report = await taxReport(betaYoga, TRIP_YEAR);
      expect(report.businessTripsExcessExpensesAmount.raw).toBe(TRIP_EXCESS);
      expect(report.taxableIncome.raw).toBe(TAXABLE_INCOME);
    });

    it('gives the same form 6111', async () => {
      const [whileAlphaIsActive, whileBetaIsActive] = await Promise.all([
        shaam6111(yoga, BETA, TRIP_YEAR),
        shaam6111(betaYoga, null, TRIP_YEAR),
      ]);
      const { taxAdjustment } = whileAlphaIsActive.data;
      expect(amountOf(taxAdjustment, 100)).toBe(TRIP_YEAR_REVENUE);
      expect(amountOf(taxAdjustment, 110)).toBe(TRIP_EXCESS);
      expect(amountOf(taxAdjustment, 500)).toBe(TAXABLE_INCOME);
      expect(whileAlphaIsActive).toEqual(whileBetaIsActive);
    });

    it('does the same for accommodation and a flight, in another year', async () => {
      const [whileAlphaIsActive, whileBetaIsActive, betaTaxReport] = await Promise.all([
        shaam6111(yoga, BETA, SECOND_TRIP_YEAR),
        shaam6111(betaYoga, null, SECOND_TRIP_YEAR),
        taxReport(betaYoga, SECOND_TRIP_YEAR),
      ]);
      expect(betaTaxReport.businessTripsExcessExpensesAmount.raw).toBe(SECOND_TRIP_EXCESS);
      expect(amountOf(whileAlphaIsActive.data.taxAdjustment, 110)).toBe(SECOND_TRIP_EXCESS);
      expect(whileAlphaIsActive).toEqual(whileBetaIsActive);
    });

    it('gives the same form 1214', async () => {
      const [whileAlphaIsActive, whileBetaIsActive] = await Promise.all([
        report1214(yoga, BETA, TRIP_YEAR),
        report1214(betaYoga, null, TRIP_YEAR),
      ]);
      expect(whileAlphaIsActive.owner.id).toBe(BETA);
      const amount = (code: string) =>
        whileAlphaIsActive.amounts.find(entry => entry.code === code)?.amount;
      // the turnover and the excess expenses
      expect(amount('094')).toBe(TRIP_YEAR_REVENUE);
      expect(amount('072')).toBe(TRIP_EXCESS);
      expect(whileAlphaIsActive).toEqual(whileBetaIsActive);
    });

    it('gives the same form 973, with its Part F filled from the books', async () => {
      const [whileAlphaIsActive, whileBetaIsActive] = await Promise.all([
        report973(yoga, BETA, TRIP_YEAR),
        report973(betaYoga, null, TRIP_YEAR),
      ]);
      expect(whileAlphaIsActive.owner.id).toBe(BETA);
      expect(whileAlphaIsActive.booksStatus).toBe('LOADED');
      expect(
        whileAlphaIsActive.partF.cells.find(({ cellId }) => cellId === 'F.r36.c7_5')?.numberValue,
      ).toBe(TAXABLE_INCOME);
      expect(whileAlphaIsActive.reconciliation).toEqual({
        booksTotal: TAXABLE_INCOME,
        formTotal: TAXABLE_INCOME,
        withinTolerance: true,
      });
      expect(whileAlphaIsActive).toEqual(whileBetaIsActive);
    });
  });

  describe('with a dollar asset partly sold in an earlier year, while the active business keeps its books in dollars', () => {
    beforeAll(async () => {
      await createAsset();
      await setLocalCurrency(ALPHA, 'USD');
    });

    afterAll(async () => {
      await setLocalCurrency(ALPHA, 'ILS');
      await withOwnerClient(BETA, removeTripRates);
    });

    // the provider on its own, with ALPHA's dollars as the session's currency and both businesses' rows
    // visible (the test's database role is not bound by row-level security)
    describe('DepreciationProvider.getDepreciationRecordsByDates', () => {
      const assetIds = async (ownerId: Owner, year: number) => {
        const currencies: Record<string, string> = { [ALPHA]: 'USD', [BETA]: 'ILS' };
        const provider = new DepreciationProvider(
          new DBProvider(db.getPool()) as unknown as TenantAwareDBClient,
          {
            getVerifiedAdminContext: async () => ({ defaultLocalCurrency: 'USD' }),
            adminContextByOwnerIdLoader: {
              load: async (id: string) => ({ defaultLocalCurrency: currencies[id] }),
            },
          } as unknown as AdminContextProvider,
        );
        const records = await provider.getDepreciationRecordsByDates({
          fromDate: `${year}-01-01`,
          toDate: `${year}-12-31`,
          ownerId,
        });
        return records.map(({ id }) => id);
      };

      it("keeps the asset, by its owner's currency", async () => {
        expect(await assetIds(BETA, ASSET_YEAR)).toEqual([ASSET_ID]);
      });

      it('returns only the assets of the owner asked for', async () => {
        // the year of the sale: the asset is still on the books, whatever the currency
        expect(await assetIds(BETA, ASSET_YEAR - 1)).toEqual([ASSET_ID]);
        expect(await assetIds(ALPHA, ASSET_YEAR - 1)).toEqual([]);
      });
    });

    it("control: has the asset in that business's own depreciation report and form 1342", async () => {
      const report = await depreciationReport(betaYoga, ASSET_YEAR);
      expect(report.summary).toEqual({
        totalDepreciableCosts: ASSET_YEAR_COST,
        reportYearClaimedDepreciation: ASSET_YEAR_DEPRECIATION,
      });
      expect(report.form1342.totalYearDepreciation).toBe(ASSET_YEAR_DEPRECIATION);
    });

    it("control: keeps it out of the active business's depreciation report and form 1342", async () => {
      const report = await depreciationReport(yoga, ASSET_YEAR);
      expect(report.summary).toEqual({
        totalDepreciableCosts: 0,
        reportYearClaimedDepreciation: 0,
      });
      expect(report.form1342.totalYearDepreciation).toBe(0);
    });

    it('gives the same form 6111, with the depreciation of the asset', async () => {
      const [whileAlphaIsActive, whileBetaIsActive] = await Promise.all([
        shaam6111(yoga, BETA, ASSET_YEAR),
        shaam6111(betaYoga, null, ASSET_YEAR),
      ]);
      expect(amountOf(whileBetaIsActive.data.taxAdjustment, 120)).toBe(ASSET_YEAR_DEPRECIATION);
      expect(whileAlphaIsActive).toEqual(whileBetaIsActive);
    });
  });

  // last: it leaves ALPHA without its settings
  describe('while the active business has no admin context', () => {
    beforeAll(async () => {
      // a business whose settings were never filled in has no admin context
      await withOwnerClient(ALPHA, async client => {
        await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [
          ALPHA,
        ]);
        await client.query(
          `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
          [ALPHA],
        );
        // the membership went with the row; added last, it is the primary one again
        await client.query(
          `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
           VALUES ($1, $2, 'business_owner')`,
          [BOTH_USER_ID, ALPHA],
        );
        await insertTripRates(client);
      });
    });

    afterAll(async () => {
      await withOwnerClient(BETA, removeTripRates);
    });

    it('has none: the reports of the active business itself fail', async () => {
      await expect(taxReport(yoga)).rejects.toThrow('Admin context not found');
    });

    it('gives the same form 6111', async () => {
      expect(await shaam6111(yoga, BETA)).toEqual(await shaam6111(betaYoga, null));
    });

    it('still compares form 901a with form 6111', async () => {
      const report = await report901a(yoga, BETA);
      expect(report.issues.map(({ code }) => code)).toContain(
        'FORM_6111_DOMESTIC_REVENUE_MISMATCH',
      );
      expect(report).toEqual(await report901a(betaYoga, null));
    });

    it('gives the same forms 1214 and 973', async () => {
      expect(await report1214(yoga, BETA, TRIP_YEAR)).toEqual(
        await report1214(betaYoga, null, TRIP_YEAR),
      );
      const report = await report973(yoga, BETA, TRIP_YEAR);
      expect(report.booksStatus).toBe('LOADED');
      expect(report).toEqual(await report973(betaYoga, null, TRIP_YEAR));
    });
  });
});
