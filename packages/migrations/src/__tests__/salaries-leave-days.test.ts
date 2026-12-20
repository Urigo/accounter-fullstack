import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import z from 'zod';
import salariesLeaveDays from '../actions/2026-12-21T12-00-00.salaries-leave-days.js';
import employerCostsOptIn from '../actions/2026-12-21T12-30-00.vacation-reserve-employer-costs-opt-in.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_leave_days_${Date.now()}`;

/** The migration before the one under test: the fixture is seeded into the schema it leaves. */
const PREVIOUS_MIGRATION = MIGRATIONS[MIGRATIONS.indexOf(salariesLeaveDays) - 1]!.name;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

/* All ids and figures are made up. */
const OWNER = id(1);
const IMPORTED = id(2); // spreadsheet history: minus the days taken
const ENGINE = id(3); // a month finalized by the payroll engine
const MANUAL = id(4); // a positive figure typed into the form
const RUN = id(10);
const DRAFT_RUN = id(11);
const CHARGE = id(12);

/** [employee, month, vacation_days_balance, sickness_days_balance, added_vacation_days] */
const ROWS: [string, string, string | null, string | null, string | null][] = [
  [IMPORTED, '2025-01', '0', '0', null],
  [IMPORTED, '2025-02', '-2.5', '-1', null],
  [IMPORTED, '2025-03', null, null, null],
  [ENGINE, '2025-01', '-1', '0', null],
  [ENGINE, '2025-02', '13.5', '18', '1.5'],
  // a draft run's payslip is not history: this row is an imported one
  [ENGINE, '2025-03', '-3', '0', null],
  [MANUAL, '2025-01', '7', '-2', null],
];

const SalaryRow = z.object({
  employee_id: z.string(),
  month: z.string(),
  vacation_days_taken: z.string().nullable(),
  vacation_days_accrued: z.string().nullable(),
  vacation_days_balance: z.string().nullable(),
  sickness_days_taken: z.string().nullable(),
  sickness_days_accrued: z.string().nullable(),
  sickness_days_balance: z.string().nullable(),
  source: z.string().nullable(),
});

describe('salaries leave days migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;
  const logs: string[] = [];

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the salaries leave days migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.transaction(async connection => {
      // Skip the foreign keys (no charges, funds or employees needed) and RLS.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
        VALUES (${OWNER}, 'owner', 'business', ${OWNER})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${OWNER}, ${OWNER})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES (${OWNER}, ${OWNER})
      `);
      for (const employee of [IMPORTED, ENGINE, MANUAL]) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
          VALUES (${employee}, 'employee', 'business', ${OWNER})
        `);
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${employee}, ${OWNER})
        `);
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.employees (business_id, owner_id, employer, start_work_date)
          VALUES (${employee}, ${OWNER}, ${OWNER}, '2024-01-01')
        `);
      }
      for (const [employee, month, vacation, sick, added] of ROWS) {
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.salaries (
            owner_id, employer, employee_id, month, direct_payment_amount,
            vacation_days_balance, sickness_days_balance, added_vacation_days
          ) VALUES (
            ${OWNER}, ${OWNER}, ${employee}, ${month}, 1000, ${vacation}, ${sick}, ${added}
          )
        `);
      }
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.payroll_runs (id, owner_id, month, status, charge_id)
        VALUES (${RUN}, ${OWNER}, '2025-02', 'FINALIZED', ${CHARGE}),
          (${DRAFT_RUN}, ${OWNER}, '2025-03', 'DRAFT', NULL)
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.payslips (
          owner_id, run_id, employee_id, month, gross, net, employer_cost, result, ytd
        ) VALUES (
          ${OWNER}, ${RUN}, ${ENGINE}, '2025-02', 1, 1, 1,
          '{"vacationUsed": 2, "sickUsed": 1, "sickAccrued": 1.5, "vacationBalance": 13.5}', '{}'
        ), (
          ${OWNER}, ${DRAFT_RUN}, ${ENGINE}, '2025-03', 1, 1, 1, '{"vacationUsed": 9}', '{}'
        )
      `);
    });

    const log = vi.spyOn(console, 'log').mockImplementation((message: unknown) => {
      logs.push(String(message));
    });
    try {
      await runMigrations({
        slonik: testPool,
        migrations: [...MIGRATIONS],
        runTo: salariesLeaveDays.name,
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

  const readRows = () =>
    asSuperuser(connection =>
      connection.any(
        sql.type(SalaryRow)`
          SELECT employee_id, month,
            vacation_days_taken::text, vacation_days_accrued::text, vacation_days_balance::text,
            sickness_days_taken::text, sickness_days_accrued::text, sickness_days_balance::text,
            source
          FROM accounter_schema.salaries
          ORDER BY employee_id, month
        `,
      ),
    );

  it('moves imported figures to days taken and clears their balance', async () => {
    const rows = (await readRows()).filter(row => row.employee_id === IMPORTED);
    expect(rows).toEqual([
      expect.objectContaining({
        month: '2025-01',
        vacation_days_taken: '0.00',
        vacation_days_balance: null,
        sickness_days_taken: '0.00',
        sickness_days_balance: null,
        source: null,
      }),
      expect.objectContaining({
        month: '2025-02',
        vacation_days_taken: '2.50',
        vacation_days_balance: null,
        sickness_days_taken: '1.00',
        source: null,
      }),
      expect.objectContaining({
        month: '2025-03',
        vacation_days_taken: null,
        vacation_days_balance: null,
        sickness_days_taken: null,
      }),
    ]);
  });

  it('keeps the balances of payroll-engine months and fills their days taken from the payslip', async () => {
    const rows = (await readRows()).filter(row => row.employee_id === ENGINE);
    expect(rows).toEqual([
      expect.objectContaining({ month: '2025-01', vacation_days_taken: '1.00', source: null }),
      {
        employee_id: ENGINE,
        month: '2025-02',
        vacation_days_taken: '2.00',
        vacation_days_accrued: '1.50',
        vacation_days_balance: '13.50',
        sickness_days_taken: '1.00',
        sickness_days_accrued: '1.50',
        sickness_days_balance: '18.00',
        source: 'PAYROLL_ENGINE',
      },
      // the draft run's payslip did not make it an engine month
      expect.objectContaining({
        month: '2025-03',
        vacation_days_taken: '3.00',
        vacation_days_balance: null,
        source: null,
      }),
    ]);
  });

  it('clears a positive figure without guessing, and logs it for review', async () => {
    const [row] = (await readRows()).filter(r => r.employee_id === MANUAL);
    expect(row).toEqual(
      expect.objectContaining({
        vacation_days_taken: null,
        vacation_days_balance: null,
        // the sick figure of the same row was an ordinary days-taken one
        sickness_days_taken: '2.00',
        sickness_days_balance: null,
      }),
    );

    const entries = await asSuperuser(connection =>
      connection.any(
        sql.type(
          z.object({
            business_id: z.string(),
            entity: z.string(),
            entity_id: z.string(),
            details: z.record(z.string(), z.unknown()),
          }),
        )`
          SELECT business_id, entity, entity_id, details
          FROM accounter_schema.audit_logs
          WHERE action = 'SALARY_LEAVE_DAYS_NEEDS_REVIEW'
        `,
      ),
    );
    expect(entries).toEqual([
      {
        business_id: OWNER,
        entity: 'salaries',
        entity_id: `${MANUAL}:2025-01`,
        details: {
          migration: '2026-12-21T12-00-00.salaries-leave-days',
          owner_id: OWNER,
          employee_id: MANUAL,
          month: '2025-01',
          vacation_days_balance: 7,
          sickness_days_balance: null,
        },
      },
    ]);
  });

  it('logs counts only', () => {
    expect(logs.join('\n')).toContain('1 payroll-engine record(s)');
    expect(logs.join('\n')).toContain('1 record(s) with a positive figure');
    expect(logs.join('\n')).toContain('1 employee(s) have payroll-engine months after imported ones');
    expect(logs.join('\n')).not.toContain(MANUAL);
  });

  it('refuses a balance on a record with no source, and an unknown source', async () => {
    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.salaries SET vacation_days_balance = -1
          WHERE employee_id = ${IMPORTED} AND month = '2025-01'
        `),
      ),
    ).rejects.toMatchObject({ cause: { constraint: 'salaries_leave_source_check' } });
    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.salaries SET source = 'SPREADSHEET'
          WHERE employee_id = ${IMPORTED} AND month = '2025-01'
        `),
      ),
    ).rejects.toMatchObject({ cause: { constraint: 'salaries_source_check' } });
  });

  it('adds the optional vacation reserve settings, within their ranges', async () => {
    await asSuperuser(connection =>
      connection.query(sql.unsafe`
        UPDATE accounter_schema.businesses_admin
        SET vacation_reserve_divisor_five_day_week = 22,
          vacation_reserve_divisor_six_day_week = 26,
          vacation_reserve_employer_cost_rate = 0
        WHERE id = ${OWNER}
      `),
    );
    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.businesses_admin SET vacation_reserve_divisor_five_day_week = 0
          WHERE id = ${OWNER}
        `),
      ),
    ).rejects.toMatchObject({
      cause: { constraint: 'businesses_admin_vacation_reserve_divisors_check' },
    });
    await expect(
      asSuperuser(connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.businesses_admin SET vacation_reserve_employer_cost_rate = 120
          WHERE id = ${OWNER}
        `),
      ),
    ).rejects.toMatchObject({
      cause: { constraint: 'businesses_admin_vacation_reserve_employer_cost_rate_check' },
    });
  });

  it('forces row level security again, and on the new table', async () => {
    const tables = await asSuperuser(connection =>
      connection.any(
        sql.type(z.object({ relname: z.string(), relforcerowsecurity: z.boolean() }))`
          SELECT relname, relforcerowsecurity
          FROM pg_class
          WHERE relnamespace = 'accounter_schema'::regnamespace
            AND relname IN (
              'salaries', 'payslips', 'payroll_runs', 'businesses_admin', 'employee_leave_balances'
            )
          ORDER BY relname
        `,
      ),
    );
    expect(tables).toEqual([
      { relname: 'businesses_admin', relforcerowsecurity: true },
      { relname: 'employee_leave_balances', relforcerowsecurity: true },
      { relname: 'payroll_runs', relforcerowsecurity: true },
      { relname: 'payslips', relforcerowsecurity: true },
      { relname: 'salaries', relforcerowsecurity: true },
    ]);
  });

  it('can run again without changing anything', async () => {
    const before = await readRows();
    await testPool.transaction(connection => salariesLeaveDays.run({ sql: sql.unsafe, connection }));
    expect(await readRows()).toEqual(before);
  });

  it('then makes employer costs in the reserve opt-in: off for every business, and can run again', async () => {
    await runMigrations({
      slonik: testPool,
      migrations: [...MIGRATIONS],
      runTo: employerCostsOptIn.name,
    });
    // the migration returns its query, which the migrator runs: run it once more here
    await testPool.transaction(async connection => {
      const query = await employerCostsOptIn.run({ sql: sql.unsafe, connection });
      if (query) {
        await connection.query(query);
      }
    });
    const settings = await asSuperuser(connection =>
      connection.many(
        sql.type(z.object({ vacation_reserve_include_employer_costs: z.boolean() }))`
          SELECT vacation_reserve_include_employer_costs FROM accounter_schema.businesses_admin
        `,
      ),
    );
    expect(settings.every(row => row.vacation_reserve_include_employer_costs === false)).toBe(true);
  });
});
