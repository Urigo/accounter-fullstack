import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import z from 'zod';
import yearEndFinancialCharges from '../actions/2026-12-22T16-00-00.year-end-financial-charges.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_year_end_charges_${Date.now()}`;

/** The migration before the one under test: the fixture is seeded into the schema it leaves. */
const PREVIOUS_MIGRATION = MIGRATIONS[MIGRATIONS.indexOf(yearEndFinancialCharges) - 1]!.name;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

/* All ids are made up. */
const OWNER = id(1);
const OTHER_OWNER = id(2);
const CATEGORY = {
  revaluation: id(101),
  bankDepositInterest: id(102),
  taxExpenses: id(103),
  depreciation: id(104),
  recoveryReserve: id(105),
  vacationReserve: id(106),
  fairValueAdjustment: id(107),
  manual: id(108),
};

/** [charge id, owner, type, tax category, description] */
const CHARGES: [string, string, string, string, string][] = [
  // one charge for its slot: registered
  [id(201), OWNER, 'FINANCIAL', CATEGORY.depreciation, 'Depreciation charge for 2024'],
  [id(202), OWNER, 'FINANCIAL', CATEGORY.revaluation, 'Revaluation charge for 2025-12-31'],
  [
    id(203),
    OWNER,
    'FINANCIAL',
    CATEGORY.bankDepositInterest,
    'Bank deposits revaluation charge for 2025-12-31',
  ],
  [id(204), OWNER, 'FINANCIAL', CATEGORY.fairValueAdjustment, 'Securities fair value charge for 2025'],
  // an edited description that still names the year
  [id(205), OWNER, 'FINANCIAL', CATEGORY.taxExpenses, 'Corporate tax 2025, after the assessment'],
  // two charges for one slot: neither registered
  [id(211), OWNER, 'FINANCIAL', CATEGORY.depreciation, 'Depreciation charge for 2025'],
  [id(212), OWNER, 'FINANCIAL', CATEGORY.depreciation, 'Depreciation charge for 2025 (copy)'],
  // not a year-end charge of any slot
  [id(221), OWNER, 'FINANCIAL', CATEGORY.manual, 'Recovery reserve charge for 2025'],
  [id(222), OWNER, 'FINANCIAL', CATEGORY.vacationReserve, 'Vacation reserves charge'],
  [id(223), OWNER, 'FINANCIAL', CATEGORY.revaluation, 'Revaluation charge for 2025-02-30'],
  [id(224), OWNER, 'COMMON', CATEGORY.recoveryReserve, 'Recovery reserve charge for 2025'],
  [id(225), OWNER, 'FINANCIAL', CATEGORY.recoveryReserve, 'Recovery reserve charge for 1999'],
  // another business, whose admin context sets none of these categories
  [id(231), OTHER_OWNER, 'FINANCIAL', CATEGORY.depreciation, 'Depreciation charge for 2025'],
];

const Registered = z.object({
  charge_id: z.string(),
  owner_id: z.string(),
  kind: z.string(),
  period: z.string(),
});

describe('year-end financial charges migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;
  const logs: string[] = [];

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the year-end financial charges migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.transaction(async connection => {
      // Skip the foreign keys (no tax categories needed) and RLS.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      for (const owner of [OWNER, OTHER_OWNER]) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
          VALUES (${owner}, 'owner', 'business', ${owner})
        `);
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${owner}, ${owner})
        `);
      }
      // businesses_admin_admin_context_complete: the core settings are all set or none is
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses_admin (
          id, owner_id,
          default_tax_category_id, vat_business_id, input_vat_tax_category_id,
          output_vat_tax_category_id, tax_business_id, social_security_business_id,
          exchange_rate_tax_category_id, income_exchange_rate_tax_category_id, fee_tax_category_id,
          general_fee_tax_category_id, fine_tax_category_id, untaxable_gifts_tax_category_id,
          balance_cancellation_tax_category_id, development_foreign_tax_category_id,
          development_local_tax_category_id, expenses_to_pay_tax_category_id,
          expenses_in_advance_tax_category_id, income_to_collect_tax_category_id,
          salary_excess_expenses_tax_category_id, locality,
          exchange_rate_revaluation_tax_category_id, bank_deposit_interest_income_tax_category_id,
          tax_expenses_tax_category_id, accumulated_depreciation_tax_category_id,
          recovery_reserve_tax_category_id, vacation_reserve_tax_category_id, securities_context
        ) VALUES (
          ${OWNER}, ${OWNER},
          ${CATEGORY.manual}, ${OWNER}, ${CATEGORY.manual},
          ${CATEGORY.manual}, ${OWNER}, ${OWNER},
          ${CATEGORY.manual}, ${CATEGORY.manual}, ${CATEGORY.manual},
          ${CATEGORY.manual}, ${CATEGORY.manual}, ${CATEGORY.manual},
          ${CATEGORY.manual}, ${CATEGORY.manual},
          ${CATEGORY.manual}, ${CATEGORY.manual},
          ${CATEGORY.manual}, ${CATEGORY.manual},
          ${CATEGORY.manual}, 'ISR',
          ${CATEGORY.revaluation}, ${CATEGORY.bankDepositInterest},
          ${CATEGORY.taxExpenses}, ${CATEGORY.depreciation},
          ${CATEGORY.recoveryReserve}, ${CATEGORY.vacationReserve},
          ${JSON.stringify({
            taxCategories: { foreignSecuritiesFairValueAdjustment: CATEGORY.fairValueAdjustment },
          })}::jsonb
        )
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses_admin (id, owner_id, securities_context)
        VALUES (${OTHER_OWNER}, ${OTHER_OWNER}, '{"taxCategories": {"foreignSecuritiesFairValueAdjustment": "not-a-uuid"}}'::jsonb)
      `);
      for (const [chargeId, owner, type, taxCategory, description] of CHARGES) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.charges (id, owner_id, type, tax_category_id, user_description)
          VALUES (${chargeId}, ${owner}, ${type}::accounter_schema.charge_type, ${taxCategory}, ${description})
        `);
      }
    });

    const log = vi.spyOn(console, 'log').mockImplementation((message: unknown) => {
      logs.push(String(message));
    });
    try {
      await runMigrations({
        slonik: testPool,
        migrations: [...MIGRATIONS],
        runTo: yearEndFinancialCharges.name,
      });
    } finally {
      log.mockRestore();
    }
  }, 180_000);

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (rootPool) {
      try {
        await rootPool.query(sql.unsafe`
          SELECT pg_terminate_backend(pg_stat_activity.pid)
          FROM pg_stat_activity
          WHERE pg_stat_activity.datname = ${TEST_DB_NAME}
            AND pid <> pg_backend_pid();
        `);
        await rootPool.query(sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])}`);
      } catch (e) {
        console.error('Failed to cleanup test database', e);
      }
      await rootPool.end();
    }
  });

  async function asSuperuser<T>(
    read: (connection: Parameters<Parameters<DatabasePool['transaction']>[0]>[0]) => Promise<T>,
  ) {
    return testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      return read(connection);
    });
  }

  const readRegistered = () =>
    asSuperuser(connection =>
      connection.any(
        sql.type(Registered)`
          SELECT charge_id, owner_id, kind, period::text
          FROM accounter_schema.year_end_financial_charges
          ORDER BY charge_id
        `,
      ),
    );

  it('registers each slot that exactly one charge fits, by tax category and described period', async () => {
    expect(await readRegistered()).toEqual([
      { charge_id: id(201), owner_id: OWNER, kind: 'DEPRECIATION', period: '2024-12-31' },
      { charge_id: id(202), owner_id: OWNER, kind: 'REVALUATION', period: '2025-12-31' },
      {
        charge_id: id(203),
        owner_id: OWNER,
        kind: 'BANK_DEPOSITS_REVALUATION',
        period: '2025-12-31',
      },
      { charge_id: id(204), owner_id: OWNER, kind: 'SECURITIES_FAIR_VALUE', period: '2025-12-31' },
      { charge_id: id(205), owner_id: OWNER, kind: 'TAX_EXPENSES', period: '2025-12-31' },
    ]);
  });

  it('reports how many it registered and how many slots it left', () => {
    expect(logs).toContain(
      'year-end financial charges: 5 charge(s) registered; 1 slot(s) with more than one charge left for assignYearEndFinancialCharge.',
    );
  });

  it('refuses a second charge for a slot', async () => {
    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          INSERT INTO accounter_schema.year_end_financial_charges (charge_id, owner_id, kind, period)
          VALUES (${id(211)}, ${OWNER}, 'DEPRECIATION', '2024-12-31')
        `),
      ),
    ).rejects.toMatchObject({ constraint: 'year_end_financial_charges_slot_unique' });
  });

  it('refuses a yearly period other than December 31', async () => {
    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          INSERT INTO accounter_schema.year_end_financial_charges (charge_id, owner_id, kind, period)
          VALUES (${id(211)}, ${OWNER}, 'DEPRECIATION', '2025-06-30')
        `),
      ),
    ).rejects.toMatchObject({ constraint: 'year_end_financial_charges_period_check' });
  });

  it('frees the slot when its charge is deleted', async () => {
    await asSuperuser(connection =>
      connection.query(sql.unsafe`DELETE FROM accounter_schema.charges WHERE id = ${id(201)}`),
    );

    expect((await readRegistered()).map(row => row.charge_id)).not.toContain(id(201));
  });

  it('keeps row level security forced on the tables it lifted it from', async () => {
    const tables = await asSuperuser(connection =>
      connection.any(
        sql.type(z.object({ relname: z.string(), relforcerowsecurity: z.boolean() }))`
          SELECT relname::text, relforcerowsecurity
          FROM pg_class
          WHERE relnamespace = 'accounter_schema'::regnamespace
            AND relname IN ('charges', 'businesses_admin', 'year_end_financial_charges')
          ORDER BY relname
        `,
      ),
    );
    expect(tables).toEqual([
      { relname: 'businesses_admin', relforcerowsecurity: true },
      { relname: 'charges', relforcerowsecurity: true },
      { relname: 'year_end_financial_charges', relforcerowsecurity: true },
    ]);
  });
});
