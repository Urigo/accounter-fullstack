import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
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
import { qualifyTable } from './helpers/test-db-config.js';
import { queryPastLedgerLockTrigger } from './helpers/locked-ledger-records.js';
import { ensureUserAccount } from './helpers/seed-helpers.js';

/**
 * `setChargePriorPeriodYear`: marking a charge as belonging to an earlier tax year, through the real
 * application and a real database. The mark changes the tax of the years the charge is booked in, so
 * it is refused when that would be the tax of a locked year, and every change is in the audit log.
 * The tax report reads the mark. All data here is made up.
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
                throw new Error(`${String(key)} is stubbed in the charge prior period test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const OWNER_ID = makeUUID('business', 'charge-prior-period-owner');
const OTHER_OWNER_ID = makeUUID('business', 'charge-prior-period-other-owner');
/** The business `db.seedAdmin()` creates; its admin context is the template for the owners' */
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'charge-prior-period-user');
const OTHER_USER_ID = makeUUID('user', 'charge-prior-period-other-user');
const OWNERS = [
  { ownerId: OWNER_ID, userId: USER_ID },
  { ownerId: OTHER_OWNER_ID, userId: OTHER_USER_ID },
];
const OWNER_IDS = OWNERS.map(({ ownerId }) => ownerId);

/** 2023 and 2024 are locked, 2025 is open */
const LOCK_DATE = '2024-12-31';
const EXPENSES_SORT_CODE = 940;
const EXPENSES_ID = makeUUID('tax-category', 'charge-prior-period-expenses');

type GraphQLResponse = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
};

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };
/** Who the next request is of */
let actingUserId = USER_ID;

async function execute(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<GraphQLResponse> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GraphQLResponse;
}

const setYear = (chargeId: string, belongsToYear: number | null) =>
  execute(
    /* GraphQL */ `
      mutation ($chargeId: UUID!, $belongsToYear: Int) {
        setChargePriorPeriodYear(chargeId: $chargeId, belongsToYear: $belongsToYear) {
          id
          priorPeriodYear
          accountantApproval
        }
      }
    `,
    { chargeId, belongsToYear },
  );

const mergeCharges = (base: string, merged: string[]) =>
  execute(
    /* GraphQL */ `
      mutation ($base: UUID!, $merged: [UUID!]!) {
        mergeCharges(baseChargeID: $base, chargeIdsToMerge: $merged) {
          __typename
          ... on CommonError {
            message
          }
        }
      }
    `,
    { base, merged },
  );

async function withSuperuserClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.getPool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

const query = <T extends object>(text: string, params: unknown[] = []) =>
  withSuperuserClient(async client => (await client.query<T>(text, params)).rows);

async function seedCharge(ownerId = OWNER_ID, approval = 'UNAPPROVED'): Promise<string> {
  const id = randomUUID();
  await query(
    `INSERT INTO ${qualifyTable('charges')} (id, owner_id, accountant_status) VALUES ($1, $2, $3)`,
    [id, ownerId, approval],
  );
  return id;
}

/** An expense of the charge, booked on the given date */
async function seedExpense(
  chargeId: string,
  date: string,
  { amount = 100, locked = date <= LOCK_DATE }: { amount?: number; locked?: boolean } = {},
) {
  await query(
    `INSERT INTO ${qualifyTable('ledger_records')}
       (owner_id, charge_id, currency, invoice_date, value_date, description, debit_entity1,
        debit_local_amount1, locked)
     VALUES ($1, $2, 'ILS', $3, $3, 'charge-prior-period', $4, $5, $6)`,
    [OWNER_ID, chargeId, date, EXPENSES_ID, amount, locked],
  );
}

async function lockLedger(date: string) {
  await query(`UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`, [
    date,
    OWNER_ID,
  ]);
}

/** A business trip with one meal, which an employee paid and the charge pays back */
async function seedTrip(chargeId: string, arrival: string, departure: string, kind = 'BUSINESS') {
  const tripId = randomUUID();
  const expenseId = randomUUID();
  await query(
    `INSERT INTO ${qualifyTable('business_trips')} (id, name, owner_id, kind)
     VALUES ($1, $2, $3, $4)`,
    [tripId, `Example trip of ${arrival}, ${kind}`, OWNER_ID, kind],
  );
  await query(
    `INSERT INTO ${qualifyTable('business_trips_attendees')}
       (business_trip_id, attendee_business_id, arrival, departure, owner_id)
     VALUES ($1, $2, $3, $4, $2)`,
    [tripId, OWNER_ID, arrival, departure],
  );
  await query(
    `INSERT INTO ${qualifyTable('business_trips_transactions')}
       (id, business_trip_id, category, owner_id)
     VALUES ($1, $2, 'TRAVEL_AND_SUBSISTENCE', $3)`,
    [expenseId, tripId, OWNER_ID],
  );
  await query(
    `INSERT INTO ${qualifyTable('business_trips_employee_payments')}
       (id, charge_id, date, amount, currency, employee_business_id, owner_id)
     VALUES ($1, $2, $3, 100, 'ILS', $4, $4)`,
    [expenseId, chargeId, arrival, OWNER_ID],
  );
}

const seedMark = (chargeId: string, year: number) =>
  query(
    `INSERT INTO ${qualifyTable('charge_prior_period_adjustments')}
       (charge_id, owner_id, belongs_to_year) VALUES ($1, $2, $3)`,
    [chargeId, OWNER_ID, year],
  );

async function storedYear(chargeId: string): Promise<number | null> {
  const [row] = await query<{ belongs_to_year: number }>(
    `SELECT belongs_to_year FROM ${qualifyTable('charge_prior_period_adjustments')}
     WHERE charge_id = $1`,
    [chargeId],
  );
  return row?.belongs_to_year ?? null;
}

const auditEntries = () =>
  query<{ user_id: string; entity_id: string; details: unknown }>(
    `SELECT user_id, entity_id, details FROM ${qualifyTable('audit_logs')}
     WHERE business_id = $1 AND action = 'CHARGE_PRIOR_PERIOD_CHANGED' ORDER BY created_at`,
    [OWNER_ID],
  );

/** Deletes everything the suite created; safe to run when nothing exists */
async function removeData(includingOwners: boolean) {
  await withSuperuserClient(async client => {
    await queryPastLedgerLockTrigger(
      client,
      `DELETE FROM ${qualifyTable('ledger_records')} WHERE owner_id = ANY($1)`,
      [OWNER_IDS],
    );
    for (const [table, column] of [
      ['business_trips_employee_payments', 'owner_id'],
      ['business_trips_transactions', 'owner_id'],
      ['business_trips_attendees', 'owner_id'],
      ['business_trips', 'owner_id'],
      ['charges', 'owner_id'],
      ['audit_logs', 'business_id'],
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE ${column} = ANY($1)`, [
        OWNER_IDS,
      ]);
    }
    if (!includingOwners) {
      return;
    }
    await client.query(`DELETE FROM ${qualifyTable('tax_categories')} WHERE id = $1`, [
      EXPENSES_ID,
    ]);
    await client.query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [
      EXPENSES_ID,
    ]);
    for (const [table, column] of [
      ['corporate_tax_variables', 'corporate_id'],
      ['sort_codes', 'owner_id'],
      ['business_users', 'business_id'],
      ['businesses_admin', 'id'],
    ]) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE ${column} = ANY($1)`, [
        OWNER_IDS,
      ]);
    }
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = ANY($1)`,
      [OWNER_IDS],
    );
    for (const table of ['businesses', 'financial_entities']) {
      await client.query(`DELETE FROM ${qualifyTable(table)} WHERE id = ANY($1)`, [OWNER_IDS]);
    }
  });
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeData(true);

  await withSuperuserClient(async client => {
    for (const { ownerId, userId } of OWNERS) {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'business', NULL)`,
        [ownerId, `Charge prior period ${ownerId.slice(0, 8)}`],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'ISR', $1)`,
        [ownerId],
      );
      await client.query(
        `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
        [ownerId],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses_admin')} (id, owner_id) VALUES ($1, $1)`,
        [ownerId],
      );
      await copyAdminContext(client, SEEDED_ADMIN_ID, ownerId);
      await ensureUserAccount(client, userId);
      await client.query(
        `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
         VALUES ($1, $2, 'business_owner')`,
        [userId, ownerId],
      );
    }
    await client.query(
      `UPDATE ${qualifyTable('businesses_admin')} SET ledger_lock = $1 WHERE id = $2`,
      [LOCK_DATE, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('sort_codes')} (key, name, owner_id) VALUES ($1, 'Expenses', $2)`,
      [EXPENSES_SORT_CODE, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id, sort_code)
       VALUES ($1, 'Example expenses', 'tax_category', $2, $3)`,
      [EXPENSES_ID, OWNER_ID, EXPENSES_SORT_CODE],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('tax_categories')} (id, owner_id) VALUES ($1, $2)`,
      [EXPENSES_ID, OWNER_ID],
    );
    await client.query(
      `INSERT INTO ${qualifyTable('corporate_tax_variables')}
         (corporate_id, owner_id, date, tax_rate, original_tax_rate)
       VALUES ($1, $1, '2020-01-01', 23, 23)`,
      [OWNER_ID],
    );
  });

  const pool = db.getPool();
  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: actingUserId } }),
  });
});

beforeEach(async () => {
  actingUserId = USER_ID;
  await removeData(false);
  await lockLedger(LOCK_DATE);
});

afterAll(async () => {
  if (!db) {
    return;
  }
  await removeData(true);
  await db.close();
});

describe('setChargePriorPeriodYear', () => {
  it('marks a charge, changes the year and removes the mark, each in the audit log once', async () => {
    const chargeId = await seedCharge();
    await seedExpense(chargeId, '2025-02-01');

    expect((await setYear(chargeId, 2024)).data?.setChargePriorPeriodYear).toMatchObject({
      id: chargeId,
      priorPeriodYear: 2024,
    });
    await setYear(chargeId, 2024); // no change, so nothing to log
    expect((await setYear(chargeId, 2023)).errors).toBeUndefined();
    const removed = await setYear(chargeId, null);
    expect(removed.data?.setChargePriorPeriodYear).toMatchObject({ priorPeriodYear: null });

    expect(await storedYear(chargeId)).toBeNull();
    expect(await auditEntries()).toEqual(
      [
        { before: null, after: 2024 },
        { before: 2024, after: 2023 },
        { before: 2023, after: null },
      ].map(details => ({ user_id: USER_ID, entity_id: chargeId, details })),
    );
  });

  it('returns an approved charge to pending', async () => {
    const chargeId = await seedCharge(OWNER_ID, 'APPROVED');
    await seedExpense(chargeId, '2025-02-01');
    expect((await setYear(chargeId, 2024)).data?.setChargePriorPeriodYear).toMatchObject({
      accountantApproval: 'PENDING',
    });
  });

  it('refuses when the change would alter the tax of a locked year, set and removed alike', async () => {
    const chargeId = await seedCharge();
    await seedExpense(chargeId, '2024-06-01');

    const refused = await setYear(chargeId, 2023);
    expect(refused.errors?.[0].extensions?.code).toBe('LEDGER_LOCK_ERROR');
    expect(refused.errors?.[0].message).toContain('locked ledger records in 2024');
    expect(await storedYear(chargeId)).toBeNull();

    // a mark made while the year was open stays with the year once it is locked
    await query(
      `INSERT INTO ${qualifyTable('charge_prior_period_adjustments')}
         (charge_id, owner_id, belongs_to_year) VALUES ($1, $2, 2023)`,
      [chargeId, OWNER_ID],
    );
    expect((await setYear(chargeId, null)).errors?.[0].extensions?.code).toBe('LEDGER_LOCK_ERROR');
    expect((await setYear(chargeId, 2024)).errors?.[0].extensions?.code).toBe('LEDGER_LOCK_ERROR');
    expect(await storedYear(chargeId)).toBe(2023);
    expect(await auditEntries()).toEqual([]);
  });

  it('refuses a record that carries the lock flag after the ledger was reopened', async () => {
    const chargeId = await seedCharge();
    await seedExpense(chargeId, '2025-02-01', { locked: true });
    expect((await setYear(chargeId, 2024)).errors?.[0].extensions?.code).toBe('LEDGER_LOCK_ERROR');
  });

  it('allows it when the locked records are of the earlier year itself', async () => {
    const chargeId = await seedCharge();
    await seedExpense(chargeId, '2024-12-01');
    await seedExpense(chargeId, '2025-02-01');
    expect((await setYear(chargeId, 2024)).errors).toBeUndefined();
    expect(await storedYear(chargeId)).toBe(2024);
  });

  it('refuses a year that is not before the one the charge is booked in, or is no tax year', async () => {
    const chargeId = await seedCharge();
    await seedExpense(chargeId, '2025-02-01');
    expect((await setYear(chargeId, 2025)).errors?.[0].message).toContain(
      'books no income or expense after 2025',
    );
    expect((await setYear(chargeId, 202)).errors?.[0].message).toContain('from 2000 to 2100');
    expect(await storedYear(chargeId)).toBeNull();
  });

  it('allows a change of year that leaves what is counted in a locked year as it was', async () => {
    const chargeId = await seedCharge();
    await seedExpense(chargeId, '2024-06-01');
    await query(
      `INSERT INTO ${qualifyTable('charge_prior_period_adjustments')}
         (charge_id, owner_id, belongs_to_year) VALUES ($1, $2, 2023)`,
      [chargeId, OWNER_ID],
    );
    expect((await setYear(chargeId, 2022)).errors).toBeUndefined();
    expect(await storedYear(chargeId)).toBe(2022);
  });

  describe('of a charge that paid for a business trip over the year end', () => {
    /** Booked in 2026 alone, so no ledger record of it is locked */
    const seedTripCharge = async (arrival: string, departure: string, kind?: string) => {
      const chargeId = await seedCharge();
      await seedExpense(chargeId, '2026-01-20');
      await seedTrip(chargeId, arrival, departure, kind);
      return chargeId;
    };
    const refusal = async (chargeId: string, year: number | null) => {
      const [error] = (await setYear(chargeId, year)).errors ?? [];
      return error && { code: error.extensions?.code, message: error.message };
    };
    const IN_LOCKED_2025 = {
      code: 'LEDGER_LOCK_ERROR',
      message: expect.stringContaining(
        'which is partly in the locked year 2025, and the change would alter the tax of that year',
      ),
    };

    it.each([
      ['end', '2025-12-28', '2026-01-03'],
      ['start', '2024-12-28', '2025-01-03'],
    ])(
      'is refused when the trip crosses the %s of a locked year after 2024',
      async (_, arrival, departure) => {
        const chargeId = await seedTripCharge(arrival, departure);
        await lockLedger('2025-12-31');

        expect(await refusal(chargeId, 2024)).toEqual(IN_LOCKED_2025);
        // of 2025 itself, it stays in the part of 2025
        expect(await refusal(chargeId, 2025)).toBeUndefined();
        expect(await refusal(chargeId, 2024)).toEqual(IN_LOCKED_2025);
        expect(await refusal(chargeId, null)).toBeUndefined();
        expect(await storedYear(chargeId)).toBeNull();
      },
    );

    it('is refused with the name of the trip', async () => {
      const chargeId = await seedTripCharge('2025-12-28', '2026-01-03');
      await lockLedger('2025-12-31');
      expect((await refusal(chargeId, 2024))?.message).toContain(
        'it paid expenses of the business trip "Example trip of 2025-12-28, BUSINESS"',
      );
    });

    it('is refused when it takes a mark off, and not when both years are earlier', async () => {
      const chargeId = await seedTripCharge('2025-12-28', '2026-01-03');
      await seedMark(chargeId, 2024);
      await lockLedger('2025-12-31');

      expect(await refusal(chargeId, null)).toEqual(IN_LOCKED_2025);
      expect(await refusal(chargeId, 2025)).toEqual(IN_LOCKED_2025);
      expect(await storedYear(chargeId)).toBe(2024);
      expect(await refusal(chargeId, 2023)).toBeUndefined();
      expect(await storedYear(chargeId)).toBe(2023);
    });

    it('is allowed when it changes no locked year', async () => {
      // a locked 2024 leaves these trips out, and 2025 is open
      const overLocked2024 = await seedTripCharge('2024-12-28', '2025-01-03');
      expect(await refusal(overLocked2024, 2023)).toBeUndefined();

      await lockLedger('2025-12-31');
      // a year takes a trip within it out by its own records, and 2025 has none of the charge
      const within2025 = await seedTripCharge('2025-06-01', '2025-06-05');
      expect(await refusal(within2025, 2024)).toBeUndefined();
      // an event for the employees has no excess expenses
      const event = await seedTripCharge('2025-12-28', '2026-01-03', 'WELFARE');
      expect(await refusal(event, 2024)).toBeUndefined();
    });
  });

  it('refuses a charge that only pays, after the year, what it booked in it', async () => {
    const chargeId = await seedCharge();
    await seedExpense(chargeId, '2024-12-01');
    // a balance-sheet record: the business itself stands in for a bank and a supplier
    await query(
      `INSERT INTO ${qualifyTable('ledger_records')}
         (owner_id, charge_id, currency, invoice_date, value_date, description, debit_entity1,
          debit_local_amount1)
       VALUES ($1, $2, 'ILS', '2025-02-01', '2025-02-01', 'charge-prior-period', $1, 100)`,
      [OWNER_ID, chargeId],
    );
    expect((await setYear(chargeId, 2024)).errors?.[0].message).toContain(
      'books no income or expense after 2024',
    );
  });

  it("refuses another business's charge", async () => {
    const chargeId = await seedCharge();
    actingUserId = OTHER_USER_ID;
    expect((await setYear(chargeId, 2024)).errors?.[0].message).toContain('not found');
    expect(await storedYear(chargeId)).toBeNull();
  });
});

describe('a marked charge', () => {
  it('is merged only with charges of the same prior period', async () => {
    const [base, merged] = [await seedCharge(), await seedCharge()];
    await seedExpense(base, '2025-02-01');
    await seedExpense(merged, '2025-03-01');
    await setYear(base, 2024);

    const refused = await mergeCharges(base, [merged]);
    expect(JSON.stringify(refused)).toContain('do not have the same prior period');
    expect(await query(`SELECT 1 FROM ${qualifyTable('charges')} WHERE id = $1`, [merged])).toHaveLength(1);

    await setYear(merged, 2024);
    expect((await mergeCharges(base, [merged])).data?.mergeCharges).toEqual({
      __typename: 'MergeChargeSuccessfulResult',
    });
    // the merged charge is deleted, and its mark with it
    expect(await storedYear(base)).toBe(2024);
    expect(await storedYear(merged)).toBeNull();
  });

  it('is added back in the tax report of the year it is booked in', async () => {
    const taxReport = async () => {
      const { data, errors } = await execute(/* GraphQL */ `
        {
          taxReport(reportYear: 2025, referenceYears: []) {
            report {
              profitBeforeTax {
                amount {
                  raw
                }
              }
              priorPeriodAdjustments {
                amount {
                  raw
                }
              }
              taxableIncome {
                raw
              }
            }
          }
        }
      `);
      expect(errors).toBeUndefined();
      const { report } = data!.taxReport as {
        report: Record<string, { raw: number; amount: { raw: number } }>;
      };
      return {
        profit: report.profitBeforeTax.amount.raw,
        priorPeriod: report.priorPeriodAdjustments.amount.raw,
        taxable: report.taxableIncome.raw,
      };
    };
    const [late, ofTheYear] = [await seedCharge(), await seedCharge()];
    await seedExpense(late, '2025-02-01', { amount: 70 });
    await seedExpense(ofTheYear, '2025-03-01', { amount: 30 });

    expect(await taxReport()).toEqual({ profit: -100, priorPeriod: 0, taxable: -100 });
    await setYear(late, 2024);
    expect(await taxReport()).toEqual({ profit: -100, priorPeriod: 70, taxable: -30 });
  });

  it('raises the year-end tax charge by the tax on it', async () => {
    const [{ tax_expenses_tax_category_id: taxExpensesId }] = await query<{
      tax_expenses_tax_category_id: string;
    }>(
      `SELECT tax_expenses_tax_category_id FROM ${qualifyTable('businesses_admin')} WHERE owner_id = $1`,
      [OWNER_ID],
    );
    const taxCharge = randomUUID();
    await query(
      `INSERT INTO ${qualifyTable('charges')} (id, owner_id, type, tax_category_id, user_description)
       VALUES ($1, $2, 'FINANCIAL', $3, 'Tax expenses for 2025')`,
      [taxCharge, OWNER_ID, taxExpensesId],
    );
    const [refund, late] = [await seedCharge(), await seedCharge()];
    // a negative expense stands in for the profit of the year
    await seedExpense(refund, '2025-01-10', { amount: -1000 });
    await seedExpense(late, '2025-02-01', { amount: 100 });

    const bookedTax = async () => {
      const response = await execute(
        /* GraphQL */ `
          mutation ($chargeIds: [UUID!]!) {
            regenerateLedgerRecords(chargeIds: $chargeIds) {
              __typename
              ... on CommonError {
                message
              }
            }
          }
        `,
        { chargeIds: [taxCharge] },
      );
      expect(response).toEqual({
        data: { regenerateLedgerRecords: [{ __typename: 'Ledger' }] },
      });
      const records = await query<{ amount: string }>(
        `SELECT debit_local_amount1 AS amount FROM ${qualifyTable('ledger_records')}
         WHERE charge_id = $1 AND debit_entity1 = $2`,
        [taxCharge, taxExpensesId],
      );
      return records.map(({ amount }) => Number(amount));
    };
    // 23% of 900, and of 1,000 once the 100 belong to 2024
    expect(await bookedTax()).toEqual([207]);
    expect((await setYear(late, 2024)).errors).toBeUndefined();
    expect(await bookedTax()).toEqual([230]);
  });
});
