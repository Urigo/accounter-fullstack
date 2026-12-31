import { createYoga } from 'graphql-yoga';
import type { PoolClient } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../environment.js';
import { createGraphQLApp } from '../modules-app.js';
import { BusinessTripsProvider } from '../modules/business-trips/providers/business-trips.provider.js';
import { dbCleanupPlugin } from '../plugins/db-cleanup-plugin.js';
import { copyAdminContext } from './helpers/admin-context-builder.js';
import { TestDatabase } from './helpers/db-setup.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * A tax loss carried from one year to the next, through the real `taxReport` query, an opening typed
 * on form 1344 and the tax expenses charge, on a business of the suite's own. All the figures are made up.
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
                throw new Error(`${String(key)} is stubbed in the carried losses test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const OWNER_ID = makeUUID('business', 'carried-losses-owner');
const USER_ID = makeUUID('user', 'carried-losses-user');
const id = (name: string) => makeUUID('carried-losses-test', name);

const REVENUE = id('revenue');
const REGULAR_RATE_INCOME = id('regular-rate-income');
const CUSTOMER = id('customer');
const TAX_EXPENSES = id('tax-expenses');
const DEFERRED_ASSET = id('deferred-tax-asset');
const DEFERRED_EXPENSES = id('deferred-tax-expenses');
const ENTITIES = [
  REVENUE,
  REGULAR_RATE_INCOME,
  CUSTOMER,
  TAX_EXPENSES,
  DEFERRED_ASSET,
  DEFERRED_EXPENSES,
];
const BOOKS_CHARGE = id('charge');
const TAG = id('financial-tag');

const REPORT = /* GraphQL */ `
  fragment CarriedLossesYear on TaxReportYear {
    year
    annualTaxExpense {
      raw
    }
    taxAfterCarriedLosses {
      raw
    }
    warnings
    carriedLosses {
      kind
      openingTyped
      opening {
        raw
      }
      used {
        raw
      }
      added {
        raw
      }
      closing {
        raw
      }
    }
  }
  query CarriedLossesTaxReport($year: Int!, $referenceYears: [Int!]!) {
    taxReport(reportYear: $year, referenceYears: $referenceYears) {
      report {
        ...CarriedLossesYear
      }
      reference {
        ...CarriedLossesYear
      }
    }
  }
`;
const TYPE_ON_1344 = /* GraphQL */ `
  mutation CarriedLossesForm1344($year: Int!, $input: Report1344Input!) {
    updateReport1344(year: $year, input: $input) {
      id
    }
  }
`;
const CHARGE_WARNINGS = /* GraphQL */ `
  query CarriedLossesChargeWarnings($id: UUID!) {
    charge(chargeId: $id) {
      ledger {
        validate {
          errors
          warnings
        }
      }
    }
  }
`;
const GENERATE = /* GraphQL */ `
  mutation CarriedLossesTaxCharge($ownerId: UUID!, $year: TimelessDate!) {
    generateTaxExpensesCharge(ownerId: $ownerId, year: $year) {
      id
    }
  }
`;

type Yoga = { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
let db: TestDatabase;
let yoga: Yoga;

async function execute<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await response.json()) as { data?: T; errors?: unknown };
  expect(json.errors).toBeUndefined();
  return json.data!;
}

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

/** The results of a year, a loss negative: at the year's own rate, and at the regular rate */
type Books = Record<number, { main?: number; regular?: number }>;

async function removeBooks(client: PoolClient) {
  await client.query(
    `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = NULL WHERE id = $1`,
    [OWNER_ID],
  );
  for (const table of [
    'ledger_records',
    'year_end_financial_charges',
    'report_1344_profiles',
    'corporate_tax_variables',
  ]) {
    await client.query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
  }
  await client.query(
    `DELETE FROM ${qualifyTable('charge_tags')} WHERE charge_id IN
       (SELECT id FROM ${qualifyTable('charges')} WHERE owner_id = $1)`,
    [OWNER_ID],
  );
  await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE owner_id = $1`, [OWNER_ID]);
}

async function givenBooks(
  books: Books,
  { taxRate = 23, taxRateFrom = '2000-01-01' }: { taxRate?: number; taxRateFrom?: string } = {},
) {
  await withOwnerClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
       VALUES ($1, $2, 'carried losses test')
       ON CONFLICT DO NOTHING`,
      [BOOKS_CHARGE, OWNER_ID],
    );
    for (const [year, { main = 0, regular = 0 }] of Object.entries(books)) {
      for (const [account, result] of [
        [REVENUE, main],
        [REGULAR_RATE_INCOME, regular],
      ] as const) {
        if (result !== 0) {
          const sides = result > 0 ? [CUSTOMER, account] : [account, CUSTOMER];
          await client.query(
            `INSERT INTO ${qualifyTable('ledger_records')}
               (owner_id, charge_id, currency, invoice_date, value_date,
                debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
             VALUES ($1, $2, 'ILS', $3, $3, $4, $5, $6, $5)`,
            [OWNER_ID, BOOKS_CHARGE, `${year}-04-10`, sides[0], Math.abs(result), sides[1]],
          );
        }
      }
    }
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, $3, $2, 23, $1)`,
      [OWNER_ID, taxRate, taxRateFrom],
    );
  });
}

const changeTaxRate = (taxRate: number, from: string) =>
  withOwnerClient(client =>
    client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, date, tax_rate, original_tax_rate, owner_id)
       VALUES ($1, $3, $2, 23, $1)`,
      [OWNER_ID, taxRate, from],
    ),
  );

const lockLedger = (date: string) =>
  withOwnerClient(client =>
    client.query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $2 WHERE id = $1`, [
      OWNER_ID,
      date,
    ]),
  );

async function removeAll() {
  await withOwnerClient(async client => {
    await removeBooks(client);
    await client.query(`DELETE FROM ${qualifyTable('tags')} WHERE owner_id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [
      USER_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE id = ANY($1)`, [
      ENTITIES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [
      ENTITIES,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('sort_codes')} WHERE owner_id = $1`, [OWNER_ID]);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_ID]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      OWNER_ID,
    ]);
  });
}

async function seed() {
  await withOwnerClient(async client => {
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
       VALUES ($1, 'Carried losses owner', 'business', NULL)`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id, vat_number)
       VALUES ($1, 'ISR', $1, '514000017')`,
      [OWNER_ID],
    );
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id, tax_treatment)
       VALUES (810, 'Revenue', $1, NULL), (991, 'Regular rate income', $1, 'REGULAR_RATE_INCOME'),
              (999, 'Tax', $1, NULL)`,
      [OWNER_ID],
    );
    for (const [entity, sortCode] of [
      [REVENUE, 810],
      [REGULAR_RATE_INCOME, 991],
      [CUSTOMER, null],
      [TAX_EXPENSES, 999],
      [DEFERRED_ASSET, null],
      [DEFERRED_EXPENSES, 999],
    ]) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
         VALUES ($1, $4, 'tax_category', $2, $3)`,
        [entity, OWNER_ID, sortCode, `Carried losses ${entity}`],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
        [entity, OWNER_ID],
      );
    }
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID, {
      tax_expenses_tax_category_id: TAX_EXPENSES,
      deferred_tax_asset_tax_category_id: DEFERRED_ASSET,
      deferred_tax_expenses_tax_category_id: DEFERRED_EXPENSES,
    });
    await client.query(
      `INSERT INTO ${qualifyTable('tags')} (id, name, owner_id) VALUES ($1, 'financial', $2)`,
      [TAG, OWNER_ID],
    );
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );
  });
}

/** Generates the year's tax charge, and returns the errors and warnings its page shows */
async function generateTaxCharge(year: number) {
  const { generateTaxExpensesCharge } = await execute<{
    generateTaxExpensesCharge: { id: string };
  }>(GENERATE, { ownerId: OWNER_ID, year: `${year}-12-31` });
  const { charge } = await execute<{
    charge: { ledger: { validate: { errors: string[]; warnings: string[] } } };
  }>(CHARGE_WARNINGS, { id: generateTaxExpensesCharge.id });
  return charge.ledger.validate;
}

/** What the year's tax expenses charge booked, debits positive */
async function booked(year: number, account: string): Promise<number> {
  const { rows } = await withOwnerClient(client =>
    client.query<{ net: string }>(
      `SELECT COALESCE(SUM(CASE WHEN debit_entity1 = $2 THEN debit_local_amount1
                                ELSE -credit_local_amount1 END), 0) AS net
       FROM ${qualifyTable('ledger_records')}
       WHERE owner_id = $1 AND $2 IN (debit_entity1, credit_entity1)
         AND EXTRACT(year FROM invoice_date) = $3`,
      [OWNER_ID, account, year],
    ),
  );
  return Number(rows[0].net);
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeAll();
  await seed();
  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(() => withOwnerClient(removeBooks));

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (db) {
    await removeAll();
  }
});

type Amount = { raw: number };
type Report = {
  year: number;
  annualTaxExpense: Amount;
  taxAfterCarriedLosses: Amount;
  warnings: string[];
  carriedLosses: Array<{
    kind: string;
    openingTyped: boolean;
    opening: Amount;
    used: Amount;
    added: Amount;
    closing: Amount;
  }>;
};
const report = async (year: number, referenceYears: number[] = []) => {
  const { taxReport } = await execute<{ taxReport: { report: Report; reference: Report[] } }>(
    REPORT,
    { year, referenceYears },
  );
  return taxReport;
};
/** [opening, used, added, closing] by kind of loss */
const balances = ({ carriedLosses }: Report) =>
  Object.fromEntries(
    carriedLosses.map(({ kind, opening, used, added, closing }) => [
      kind,
      [opening.raw, used.raw, added.raw, closing.raw],
    ]),
  );
const typeOnForm1344 = (year: number, amount: number, column = 'BUSINESS') =>
  execute(TYPE_ON_1344, { year, input: { cells: [{ column, row: 'OPENING', amount }] } });

const NOT_LOCKED = 'The losses carried into 2024 can still change: the ledger of 2023 is not locked';

describe('the tax charge beside the losses of the tax report', () => {
  const savesAnotherAmount = (here: number, inReport: number) =>
    `The deferred tax asset of earlier years saves ${here} in this charge, and the tax report of 2024 shows ${inReport} saved by losses of earlier years. See the warnings of that report. If the books of an earlier year changed after its tax charge was generated, generate the tax charges of the earlier years again in their order, and then this one`;

  it('does not use a loss whose year has no tax charge, and says which', async () => {
    await givenBooks({ 2020: { main: -100_000 }, 2024: { main: 150_000 } });
    expect(await generateTaxCharge(2024)).toEqual({
      errors: [],
      warnings: [
        'This charge does not use the tax losses of 2020, because no deferred tax asset is booked for them: the tax report of 2024 shows 23000 less tax after losses of earlier years. To use them, generate the tax charges of those years in their order, and then this one again',
      ],
    });
    expect(await booked(2024, TAX_EXPENSES)).toBe(34_500);
  });

  it('names only the loss year that is missing', async () => {
    await givenBooks({
      2022: { main: -10_000 },
      2023: { main: -20_000 },
      2024: { main: 150_000 },
    });
    await generateTaxCharge(2022);
    const { warnings } = await generateTaxCharge(2024);
    expect(warnings).toEqual([
      expect.stringMatching(/^This charge does not use the tax losses of 2023, .* shows 4600 less/),
    ]);
  });

  it('has nothing to say once the loss year has its charge', async () => {
    await givenBooks({ 2023: { main: -100_000 }, 2024: { main: 150_000 } });
    await generateTaxCharge(2023);
    expect(await generateTaxCharge(2024)).toEqual({ errors: [], warnings: [] });
    expect(await booked(2024, TAX_EXPENSES)).toBe(11_500);
  });

  it('does not use a loss that is only typed on form 1344, and says so', async () => {
    await givenBooks({ 2024: { main: 150_000 } });
    await typeOnForm1344(2024, 100_000);
    expect(await generateTaxCharge(2024)).toEqual({
      errors: [],
      warnings: [
        'This charge does not use all the losses of earlier years typed on form 1344: it uses only the deferred tax asset booked in the ledger, and the tax report of 2024 shows 23000 less tax after losses of earlier years. Ask the accountant how to book the deferred tax asset of those losses',
      ],
    });
    expect(await booked(2024, TAX_EXPENSES)).toBe(34_500);
  });

  it('names the unbooked year and the typed losses when both are missing', async () => {
    await givenBooks({ 2023: { main: -10_000 }, 2024: { main: 150_000 } });
    await typeOnForm1344(2023, 20_000);
    expect((await generateTaxCharge(2024)).warnings).toEqual([
      expect.stringMatching(/^This charge does not use the tax losses of 2023, .* shows 6900 less/),
      expect.stringMatching(/typed on form 1344: .* shows 6900 less/),
    ]);
  });

  it('says when the booked asset is of a smaller loss than the books have now', async () => {
    await givenBooks({ 2020: { main: -100_000 }, 2024: { main: 300_000 } });
    await generateTaxCharge(2020);
    // a late expense, after the tax charge of the loss year
    await givenBooks({ 2020: { main: -100_000 } }, { taxRateFrom: '2000-01-02' });
    expect(await generateTaxCharge(2024)).toEqual({
      errors: [],
      warnings: [savesAnotherAmount(23_000, 46_000)],
    });
    expect(await booked(2024, TAX_EXPENSES)).toBe(46_000);
  });

  it.each([
    ['a part of the tax', 150_000, 11_500, 23_000],
    ['the whole tax', 50_000, 0, 11_500],
  ])('says when it uses an asset the report does not, for %s', async (_, profit, tax, saved) => {
    await givenBooks({ 2023: { main: -100_000 }, 2024: { main: profit } });
    await generateTaxCharge(2023);
    await typeOnForm1344(2024, 0);
    expect(await generateTaxCharge(2024)).toEqual({
      errors: [],
      warnings: [savesAnotherAmount(saved, 0)],
    });
    expect(await booked(2024, TAX_EXPENSES)).toBe(tax);
  });
});

describe('losses carried to the next year', () => {
  it('uses the loss of a year that is not closed, and says it can change', async () => {
    await givenBooks({ 2023: { main: -100_000 }, 2024: { main: 150_000 } });

    const { report: profitYear, reference } = await report(2024, [2023]);
    expect(balances(reference[0])).toEqual({ ALL: [0, 0, 100_000, 100_000] });
    expect(reference[0].warnings).toEqual([]);
    expect(balances(profitYear)).toEqual({ ALL: [100_000, 100_000, 0, 0] });
    // 23% of 150,000, and of the 50,000 the loss leaves
    expect(profitYear.annualTaxExpense.raw).toBe(34_500);
    expect(profitYear.taxAfterCarriedLosses.raw).toBe(11_500);
    expect(profitYear.warnings).toEqual([
      NOT_LOCKED,
      expect.stringMatching(/^Losses of earlier years save 23000 of the tax of 2024 here, and 0 by/),
    ]);
  });

  it('shows the tax the year-end charge books, once the loss year is closed', async () => {
    await givenBooks({ 2023: { main: -100_000 }, 2024: { main: 150_000 } });
    await generateTaxCharge(2023);
    await generateTaxCharge(2024);
    await lockLedger('2023-12-31');

    const { report: profitYear } = await report(2024);
    expect(await booked(2024, TAX_EXPENSES)).toBe(11_500);
    expect(profitYear.taxAfterCarriedLosses.raw).toBe(11_500);
    expect(profitYear.warnings).toEqual([]);
  });

  it('uses a loss over several years, up to the income of each', async () => {
    await givenBooks({
      2021: { main: -100_000 },
      2022: { main: 30_000 },
      // 2023 has no books at all
      2024: { main: 90_000 },
    });
    const { report: last, reference } = await report(2024, [2022]);
    expect(balances(reference[0])).toEqual({ ALL: [100_000, 30_000, 0, 70_000] });
    expect(reference[0].taxAfterCarriedLosses.raw).toBe(0);
    expect(balances(last)).toEqual({ ALL: [70_000, 70_000, 0, 0] });
    expect(last.taxAfterCarriedLosses.raw).toBe(4600);
  });

  it('never offsets a loss at one rate against the income at the other', async () => {
    await givenBooks(
      {
        2022: { main: -100_000 },
        2023: { regular: 40_000 },
        2024: { main: 60_000, regular: 10_000 },
      },
      { taxRate: 12 },
    );
    for (const year of [2022, 2023, 2024]) {
      await generateTaxCharge(year);
    }
    await lockLedger('2023-12-31');

    const { report: last, reference } = await report(2024, [2023]);
    expect(balances(reference[0])).toEqual({ PREFERRED_RATE: [100_000, 0, 0, 100_000] });
    expect(reference[0].taxAfterCarriedLosses.raw).toBe(9200);
    expect(balances(last)).toEqual({ PREFERRED_RATE: [100_000, 60_000, 0, 40_000] });
    // only the 23% of the other income is left
    expect(last.taxAfterCarriedLosses.raw).toBe(2300);
    expect(last.warnings).toEqual([]);
    expect(await booked(2023, TAX_EXPENSES)).toBe(9200);
    expect(await booked(2024, TAX_EXPENSES)).toBe(2300);
  });

  it('takes an opening typed on form 1344 over the computed one', async () => {
    await givenBooks({ 2023: { main: -100_000 }, 2024: { main: 150_000 }, 2025: { main: 1000 } });
    await typeOnForm1344(2024, 160_000);

    const { report: next, reference } = await report(2025, [2024]);
    expect(reference[0].carriedLosses[0].openingTyped).toBe(true);
    expect(balances(reference[0])).toEqual({ ALL: [160_000, 150_000, 0, 10_000] });
    // typed, so not waiting for the ledger of 2023 to be locked
    expect(reference[0].warnings).not.toContain(NOT_LOCKED);
    expect(next.carriedLosses[0].openingTyped).toBe(false);
    expect(balances(next)).toEqual({ ALL: [10_000, 1000, 0, 9000] });
  });

  it('starts from an opening typed for a year before the books', async () => {
    await givenBooks({ 2024: { main: 50_000 } });
    await typeOnForm1344(2022, 20_000);
    expect(balances((await report(2024)).report)).toEqual({ ALL: [20_000, 20_000, 0, 0] });
  });

  it('names the years it cannot count for want of a tax rate', async () => {
    await givenBooks(
      { 2022: { main: -5000 }, 2023: { main: 5000 }, 2024: { main: 50_000 } },
      { taxRateFrom: '2024-01-01' },
    );
    const { report: year } = await report(2024);
    expect(year.carriedLosses).toEqual([]);
    expect(year.taxAfterCarriedLosses.raw).toBe(year.annualTaxExpense.raw);
    expect(year.warnings).toEqual([
      'Computed losses of earlier years (form 1344 columns 086, 225) are not used in 2024: no corporate tax rate is set for 2022, 2023, so it is not known what is left of them. Set the rate, or type the losses of earlier years in those columns of form 1344 of 2024 (row 1), 0 if there are none',
    ]);
  });

  it('carries an opening typed for a year without a tax rate, long before the books', async () => {
    await givenBooks({ 2024: { main: 50_000 } });
    await typeOnForm1344(2018, 500_000);
    // the form is not saved for a year without a rate: the rate was moved after it was typed
    await withOwnerClient(client =>
      client.query(
        `UPDATE ${qualifyTable('corporate_tax_variables')} SET date = '2023-01-01'
         WHERE owner_id = $1`,
        [OWNER_ID],
      ),
    );
    const { report: year } = await report(2024);
    expect(balances(year)).toEqual({ ALL: [500_000, 50_000, 0, 450_000] });
    // the years in between have no books, so there is nothing of theirs to miss
    expect(year.warnings.join()).not.toContain('are not used');
  });

  it('says when a technology loss typed alone is added to the computed loss', async () => {
    await givenBooks({ 2023: { main: -300_000 }, 2024: { main: 400_000 } });
    await typeOnForm1344(2024, 0, 'TECHNOLOGY_ENTERPRISE');
    expect(balances((await report(2024)).report)).toEqual({ ALL: [300_000, 300_000, 0, 0] });

    await typeOnForm1344(2024, 50_000, 'TECHNOLOGY_ENTERPRISE');
    const { report: year } = await report(2024);
    expect(balances(year)).toEqual({ ALL: [350_000, 350_000, 0, 0] });
    expect(year.warnings).toContain(
      'Losses of earlier years may be counted twice: 50000 is typed in column 164 of form 1344 of 2024 (row 1), and as column 086 is empty, the computed losses of 300000 are counted as well. Type column 086 too, 0 if it has none',
    );
  });

  it('says when a typed technology loss is not counted, also in the years after', async () => {
    await givenBooks({ 2024: { main: 50_000 }, 2025: { main: 50_000 } }, { taxRate: 12 });
    await typeOnForm1344(2024, 80_000, 'TECHNOLOGY_ENTERPRISE');
    const { report: next, reference } = await report(2025, [2024]);
    for (const year of [next, reference[0]]) {
      expect(year.carriedLosses).toEqual([]);
      expect(year.warnings).toEqual([
        'The losses of 80000 typed in column 164 of form 1344 of 2024 (row 1) are not counted: that year has two tax rates and no technology regime, so the column has no income to offset. Type them in column 086 if they are business losses',
      ]);
    }
  });

  it('names a change of the tax rate as why the charge books another tax', async () => {
    await givenBooks({ 2023: { main: -100_000 }, 2024: { main: 200_000 } }, { taxRate: 12 });
    await changeTaxRate(16, '2024-01-01');
    await generateTaxCharge(2023);
    await generateTaxCharge(2024);
    await lockLedger('2023-12-31');

    const { report: year } = await report(2024);
    expect(year.taxAfterCarriedLosses.raw).toBe(16_000);
    expect(await booked(2024, TAX_EXPENSES)).toBe(20_000);
    expect(year.warnings).toEqual([
      expect.stringMatching(
        /^Losses of earlier years save 16000 of the tax of 2024 here, and 12000 by .*: one cause can be that the tax rate of 2024 is not the rate of the year the loss was made in\./,
      ),
    ]);
  });

  it('warns that a profit which used up a loss is not locked', async () => {
    await givenBooks({
      2022: { main: -10_000 },
      2023: { main: 50_000 },
      2024: { main: 50_000 },
    });
    expect((await report(2024)).report.warnings).toEqual([NOT_LOCKED]);
    await lockLedger('2023-12-31');
    expect((await report(2024)).report.warnings).toEqual([]);
  });

  it('reports a year when an earlier one cannot be computed, and not that year itself', async () => {
    await givenBooks({
      2022: { main: -100_000 },
      2023: { main: 100_000 },
      2024: { main: 100_000 },
    });
    vi.spyOn(BusinessTripsProvider.prototype, 'getBusinessTripsByDates').mockImplementation(
      async ({ fromDate }) => {
        if (fromDate?.startsWith('2023')) {
          throw new Error('A trip of 2023 cannot be read');
        }
        return [];
      },
    );
    const { report: year } = await report(2024);
    // the profit of 2023 may have used the loss of 2022, so it is not used again
    expect(balances(year)).toEqual({});
    expect(year.taxAfterCarriedLosses.raw).toBe(23_000);
    expect(year.warnings).toEqual([
      'Computed losses of earlier years (form 1344 columns 086, 225) are not used in 2024: the tax of 2023 could not be computed, so it is not known what is left of them. Open the tax report of 2023 to see the error, or type the losses of earlier years in those columns of form 1344 of 2024 (row 1), 0 if there are none',
    ]);
    await expect(report(2023)).rejects.toThrow();

    await typeOnForm1344(2024, 40_000);
    const { report: typed } = await report(2024);
    expect(balances(typed)).toEqual({ ALL: [40_000, 40_000, 0, 0] });
    expect(typed.taxAfterCarriedLosses.raw).toBe(13_800);
    expect(typed.warnings).toContainEqual(expect.stringContaining('(form 1344 columns 225)'));
  });
});
