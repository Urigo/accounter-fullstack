import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Vacation and sick days on `salaries`: one meaning per column (#5725).
 *
 * `vacation_days_balance` and `sickness_days_balance` held two different things, depending on who
 * wrote the row:
 * - the payroll spreadsheet import stored minus the days taken in the month (`-1 × ניצול חופשה`),
 *   so 0, -1, -2.5 and so on;
 * - the payroll engine (finalizePayrollRun) stores the running balance at the end of the month;
 * - the manual form and the salary mutations stored whatever was typed into "Vacation Days Balance".
 *
 * From now on:
 * - `vacation_days_taken` / `sickness_days_taken`: days used in the month, in full working days.
 *   Usually 0 or more; a payroll correction can make it negative.
 * - `vacation_days_accrued` (was `added_vacation_days`) / `sickness_days_accrued`: days earned in
 *   the month.
 * - `vacation_days_redeemed`: vacation days paid out in the month (`vacation_takeout` is the amount).
 * - `vacation_days_balance` / `sickness_days_balance`: the balance at the end of the month, or null
 *   when the row does not say.
 * - `source`: who wrote the row, `IMPORT`, `PAYROLL_ENGINE` or `MANUAL`; null for a row written
 *   before sources were recorded. A row with no source holds no balance (`salaries_leave_source_check`):
 *   code from before this migration, which still writes days taken into the balance columns, fails
 *   on that check during a deploy instead of storing the old meaning.
 * - `employee_leave_balances`: an employee's vacation and sick balances at the end of a month, for
 *   history that does not start at the employee's start date (an opening balance), or to correct
 *   it. Tenant RLS as `2026-12-17T11-00-00.payroll-tables`.
 * - `businesses_admin`: three optional vacation reserve settings, the working days in a month for
 *   the daily wage of a 5-day and a 6-day week, and a flat employer cost rate.
 *
 * Existing rows:
 * - A row with a payslip of a FINALIZED payroll run for the same owner, employee and month was
 *   written by the payroll engine. It keeps its accrual and balances, and gets the days taken (and
 *   sick days accrued) from the payslip. This is reliable: payroll refuses a month that already has
 *   salary records (`MONTH_HAS_RECORDS` in `charge-payroll.helper.ts`), so a finalized month never
 *   holds an imported row.
 * - Every other row with a value of 0 or less: the value is minus the days taken. It moves to
 *   `*_taken` (sign flipped) and the balance becomes null. `-vacation_days_taken` of a row with no
 *   source gives the old value back.
 * - Every other row with a value above 0 could only come from the manual form or the API. It is
 *   not guessed: the value is cleared and an `audit_logs` entry, action
 *   `SALARY_LEAVE_DAYS_NEEDS_REVIEW`, keeps it. The vacation reserve then reports the month as
 *   having unknown days taken, so a person enters the right figure in the salary form.
 *
 * The data steps run with no tenant session, so FORCE row level security is lifted from
 * `salaries`, `payslips`, `payroll_runs` and `businesses_admin` (read for the audit entries) while
 * they run and set again after, in the migration's
 * one transaction. Every step can run twice: the rename is guarded, and the updates only touch rows
 * that still hold a balance and have no source.
 *
 * The migrator runs forward only. To roll back by hand (after rolling back
 * `2026-12-21T12-30-00.vacation-reserve-employer-costs-opt-in`, which comes after it), turn days
 * taken back into minus the days taken on every row that holds no balance, including rows imported
 * or typed in after the deploy. A row written after the deploy that does hold a balance (a manual
 * row given one) keeps it, and its days taken are lost with the column:
 * ```sql
 * ALTER TABLE accounter_schema.salaries
 *   DROP CONSTRAINT IF EXISTS salaries_leave_source_check,
 *   DROP CONSTRAINT IF EXISTS salaries_source_check;
 * UPDATE accounter_schema.salaries SET vacation_days_balance = -vacation_days_taken
 *   WHERE source IS DISTINCT FROM 'PAYROLL_ENGINE' AND vacation_days_balance IS NULL
 *     AND vacation_days_taken IS NOT NULL;
 * UPDATE accounter_schema.salaries SET sickness_days_balance = -sickness_days_taken
 *   WHERE source IS DISTINCT FROM 'PAYROLL_ENGINE' AND sickness_days_balance IS NULL
 *     AND sickness_days_taken IS NOT NULL;
 * UPDATE accounter_schema.salaries s
 *   SET vacation_days_balance = COALESCE((a.details->>'vacation_days_balance')::numeric, s.vacation_days_balance),
 *       sickness_days_balance = COALESCE((a.details->>'sickness_days_balance')::numeric, s.sickness_days_balance)
 *   FROM accounter_schema.audit_logs a
 *   WHERE a.action = 'SALARY_LEAVE_DAYS_NEEDS_REVIEW' AND a.entity = 'salaries'
 *     AND a.entity_id = s.employee_id::text || ':' || s.month;
 * ALTER TABLE accounter_schema.salaries RENAME COLUMN vacation_days_accrued TO added_vacation_days;
 * ALTER TABLE accounter_schema.salaries
 *   DROP COLUMN vacation_days_taken, DROP COLUMN vacation_days_redeemed,
 *   DROP COLUMN sickness_days_taken, DROP COLUMN sickness_days_accrued, DROP COLUMN source;
 * DROP TABLE accounter_schema.employee_leave_balances;
 * ALTER TABLE accounter_schema.businesses_admin
 *   DROP COLUMN vacation_reserve_divisor_five_day_week,
 *   DROP COLUMN vacation_reserve_divisor_six_day_week,
 *   DROP COLUMN vacation_reserve_employer_cost_rate;
 * DELETE FROM accounter_schema.migration WHERE name = '2026-12-21T12-00-00.salaries-leave-days.sql';
 * ```
 */
export default {
  name: '2026-12-21T12-00-00.salaries-leave-days.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'accounter_schema'
            AND table_name = 'salaries'
            AND column_name = 'added_vacation_days'
        ) THEN
          ALTER TABLE accounter_schema.salaries
            RENAME COLUMN added_vacation_days TO vacation_days_accrued;
        END IF;
      END
      $$;
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.salaries
        ADD COLUMN IF NOT EXISTS vacation_days_taken numeric(9, 2),
        ADD COLUMN IF NOT EXISTS vacation_days_redeemed numeric(9, 2),
        ADD COLUMN IF NOT EXISTS sickness_days_taken numeric(9, 2),
        ADD COLUMN IF NOT EXISTS sickness_days_accrued numeric(9, 2),
        ADD COLUMN IF NOT EXISTS source text
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.salaries NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.payslips NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.payroll_runs NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.businesses_admin NO FORCE ROW LEVEL SECURITY;
    `);

    const engineRows = await connection.query(sql.unsafe`
      UPDATE accounter_schema.salaries s
      SET source = 'PAYROLL_ENGINE',
          vacation_days_taken = COALESCE(s.vacation_days_taken,
            CASE WHEN jsonb_typeof(p.result->'vacationUsed') = 'number'
              THEN (p.result->>'vacationUsed')::numeric END),
          sickness_days_taken = COALESCE(s.sickness_days_taken,
            CASE WHEN jsonb_typeof(p.result->'sickUsed') = 'number'
              THEN (p.result->>'sickUsed')::numeric END),
          sickness_days_accrued = COALESCE(s.sickness_days_accrued,
            CASE WHEN jsonb_typeof(p.result->'sickAccrued') = 'number'
              THEN (p.result->>'sickAccrued')::numeric END)
      FROM accounter_schema.payslips p
      JOIN accounter_schema.payroll_runs r
        ON r.id = p.run_id AND r.status = 'FINALIZED'
      WHERE s.source IS NULL
        AND p.owner_id = s.owner_id
        AND r.owner_id = s.owner_id
        AND p.employee_id = s.employee_id
        AND p.month = s.month
    `);

    const reviewed = await connection.query(sql.unsafe`
      INSERT INTO accounter_schema.audit_logs (business_id, action, entity, entity_id, details)
      SELECT
        -- audit_logs.business_id references businesses_admin; the owner is in details either way
        (SELECT ba.id FROM accounter_schema.businesses_admin ba WHERE ba.id = s.owner_id),
        'SALARY_LEAVE_DAYS_NEEDS_REVIEW',
        'salaries',
        s.employee_id::text || ':' || s.month,
        jsonb_build_object(
          'migration', '2026-12-21T12-00-00.salaries-leave-days',
          'owner_id', s.owner_id,
          'employee_id', s.employee_id,
          'month', s.month,
          'vacation_days_balance', CASE WHEN s.vacation_days_balance > 0 THEN s.vacation_days_balance END,
          'sickness_days_balance', CASE WHEN s.sickness_days_balance > 0 THEN s.sickness_days_balance END
        )
      FROM accounter_schema.salaries s
      WHERE s.source IS NULL
        AND (s.vacation_days_balance > 0 OR s.sickness_days_balance > 0)
    `);

    await connection.query(sql.unsafe`
      UPDATE accounter_schema.salaries
      SET vacation_days_taken = CASE
            WHEN vacation_days_balance <= 0 THEN abs(vacation_days_balance)
            ELSE vacation_days_taken
          END,
          vacation_days_balance = NULL
      WHERE source IS NULL AND vacation_days_balance IS NOT NULL
    `);
    await connection.query(sql.unsafe`
      UPDATE accounter_schema.salaries
      SET sickness_days_taken = CASE
            WHEN sickness_days_balance <= 0 THEN abs(sickness_days_balance)
            ELSE sickness_days_taken
          END,
          sickness_days_balance = NULL
      WHERE source IS NULL AND sickness_days_balance IS NOT NULL
    `);

    // Engine months that follow imported ones: their balance was carried from the import by sign
    // (an imported month with no leave read as a balance of 0). Counted for the rollout check.
    const engineAfterImport = await connection.oneFirst(sql.unsafe`
      SELECT count(DISTINCT e.employee_id)::int
      FROM accounter_schema.salaries e
      WHERE e.source = 'PAYROLL_ENGINE'
        AND EXISTS (
          SELECT 1 FROM accounter_schema.salaries i
          WHERE i.employee_id = e.employee_id
            AND i.owner_id = e.owner_id
            AND i.source IS NULL
            AND i.month < e.month
        )
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.salaries FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.payslips FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.payroll_runs FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.businesses_admin FORCE ROW LEVEL SECURITY;
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.salaries
        DROP CONSTRAINT IF EXISTS salaries_source_check,
        DROP CONSTRAINT IF EXISTS salaries_leave_source_check;
      ALTER TABLE accounter_schema.salaries
        ADD CONSTRAINT salaries_source_check
          CHECK (source IS NULL OR source IN ('IMPORT', 'PAYROLL_ENGINE', 'MANUAL')),
        ADD CONSTRAINT salaries_leave_source_check
          CHECK (source IS NOT NULL OR (vacation_days_balance IS NULL AND sickness_days_balance IS NULL));

      COMMENT ON COLUMN accounter_schema.salaries.vacation_days_taken IS
        'Vacation days used in the month, in full working days (a job percentage below 100 is read as fewer full days a week). Negative only for a payroll correction. Null when not recorded.';
      COMMENT ON COLUMN accounter_schema.salaries.vacation_days_accrued IS
        'Vacation days earned in the month, in full working days (the statutory days scaled by job percentage). Null when not recorded: readers then use the statutory accrual.';
      COMMENT ON COLUMN accounter_schema.salaries.vacation_days_redeemed IS
        'Vacation days paid out in the month (vacation_takeout is the amount). Null when not recorded.';
      COMMENT ON COLUMN accounter_schema.salaries.vacation_days_balance IS
        'Vacation days balance at the end of the month, in full working days. Null when the record does not say.';
      COMMENT ON COLUMN accounter_schema.salaries.sickness_days_taken IS
        'Sick days used in the month. Null when not recorded.';
      COMMENT ON COLUMN accounter_schema.salaries.sickness_days_accrued IS
        'Sick days earned in the month. Null when not recorded: readers then use the statutory 1.5 days by job percentage.';
      COMMENT ON COLUMN accounter_schema.salaries.sickness_days_balance IS
        'Sick days balance at the end of the month. Null when the record does not say.';
      COMMENT ON COLUMN accounter_schema.salaries.source IS
        'Who wrote the record: IMPORT (payroll spreadsheet), PAYROLL_ENGINE (finalizePayrollRun) or MANUAL (form or API). Null for records written before sources were recorded (2026-12).';
    `);

    await connection.query(sql.unsafe`
      CREATE TABLE IF NOT EXISTS accounter_schema.employee_leave_balances
      (
          id           uuid        default uuidv7() not null
              constraint employee_leave_balances_pk primary key,
          owner_id     uuid                         not null
              constraint employee_leave_balances_owner_id_fk
                  references accounter_schema.businesses
                  on delete cascade,
          employee_id  uuid                         not null
              constraint employee_leave_balances_employee_id_fk
                  references accounter_schema.employees (business_id)
                  on delete cascade,
          as_of_month  text                         not null,
          vacation_days numeric(9, 2),
          sickness_days numeric(9, 2),
          note         text,
          created_by   uuid,
          created_at   timestamptz default now()    not null,
          updated_at   timestamptz default now()    not null,
          constraint employee_leave_balances_month_check
              check (as_of_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
          constraint employee_leave_balances_days_check
              check (vacation_days is not null or sickness_days is not null),
          constraint employee_leave_balances_employee_month_unique unique (employee_id, as_of_month)
      );

      COMMENT ON TABLE accounter_schema.employee_leave_balances IS
        'An employee''s vacation and sick day balances at the end of a month: an opening balance for history that does not start at the start date, or a correction. It overrides the balance computed from earlier salary records.';
      COMMENT ON COLUMN accounter_schema.employee_leave_balances.as_of_month IS
        'YYYY-MM: the balance is the one at the end of this month, after its accrual and use.';
      COMMENT ON COLUMN accounter_schema.employee_leave_balances.vacation_days IS
        'Vacation days balance, in full working days; null when this entry does not set it.';
      COMMENT ON COLUMN accounter_schema.employee_leave_balances.sickness_days IS
        'Sick days balance; null when this entry does not set it.';

      CREATE INDEX IF NOT EXISTS employee_leave_balances_owner_idx
          ON accounter_schema.employee_leave_balances (owner_id);

      DROP TRIGGER IF EXISTS set_updated_at ON accounter_schema.employee_leave_balances;
      CREATE TRIGGER set_updated_at
          BEFORE UPDATE ON accounter_schema.employee_leave_balances
          FOR EACH ROW
          EXECUTE FUNCTION accounter_schema.update_general_updated_at();

      ALTER TABLE accounter_schema.employee_leave_balances ENABLE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.employee_leave_balances FORCE ROW LEVEL SECURITY;

      DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.employee_leave_balances;
      CREATE POLICY tenant_isolation ON accounter_schema.employee_leave_balances
          FOR ALL
          USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
          WITH CHECK (owner_id = accounter_schema.get_current_business_id());

      DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.employee_leave_balances;
      CREATE POLICY tenant_isolation_delete ON accounter_schema.employee_leave_balances
          AS RESTRICTIVE
          FOR DELETE
          USING (owner_id = accounter_schema.get_current_business_id());

      DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.employee_leave_balances;
      CREATE POLICY tenant_isolation_update ON accounter_schema.employee_leave_balances
          AS RESTRICTIVE
          FOR UPDATE
          USING (owner_id = accounter_schema.get_current_business_id());
    `);

    // Vacation reserve settings of the business. All optional: null keeps the defaults.
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin
        ADD COLUMN IF NOT EXISTS vacation_reserve_divisor_five_day_week numeric(6, 2),
        ADD COLUMN IF NOT EXISTS vacation_reserve_divisor_six_day_week numeric(6, 2),
        ADD COLUMN IF NOT EXISTS vacation_reserve_employer_cost_rate numeric(6, 3);

      ALTER TABLE accounter_schema.businesses_admin
        DROP CONSTRAINT IF EXISTS businesses_admin_vacation_reserve_divisors_check,
        DROP CONSTRAINT IF EXISTS businesses_admin_vacation_reserve_employer_cost_rate_check;
      ALTER TABLE accounter_schema.businesses_admin
        ADD CONSTRAINT businesses_admin_vacation_reserve_divisors_check CHECK (
          (vacation_reserve_divisor_five_day_week IS NULL
            OR vacation_reserve_divisor_five_day_week BETWEEN 1 AND 31)
          AND (vacation_reserve_divisor_six_day_week IS NULL
            OR vacation_reserve_divisor_six_day_week BETWEEN 1 AND 31)
        ),
        ADD CONSTRAINT businesses_admin_vacation_reserve_employer_cost_rate_check CHECK (
          vacation_reserve_employer_cost_rate IS NULL
          OR vacation_reserve_employer_cost_rate BETWEEN 0 AND 100
        );

      COMMENT ON COLUMN accounter_schema.businesses_admin.vacation_reserve_divisor_five_day_week IS
        'Working days in a month for the vacation reserve daily wage of an employee with a 5-day week. Null: 21.67.';
      COMMENT ON COLUMN accounter_schema.businesses_admin.vacation_reserve_divisor_six_day_week IS
        'Working days in a month for the vacation reserve daily wage of an employee with a 6-day week. Null: 25.';
      COMMENT ON COLUMN accounter_schema.businesses_admin.vacation_reserve_employer_cost_rate IS
        'Employer costs added to the vacation reserve, in percent of the vacation pay, for every employee (0 leaves them out). Null: derived per employee from the December salary record.';
    `);

    // Counts only: no names, ids or amounts in the deploy log.
    console.log(
      `salaries leave days: ${engineRows.rowCount} payroll-engine record(s) kept their balances; ${reviewed.rowCount} record(s) with a positive figure cleared for review (audit_logs SALARY_LEAVE_DAYS_NEEDS_REVIEW); ${engineAfterImport} employee(s) have payroll-engine months after imported ones: compare their balances with the payslips.`,
    );
  },
} satisfies MigrationExecutor;
