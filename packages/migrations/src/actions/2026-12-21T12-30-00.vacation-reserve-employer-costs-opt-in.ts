import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Employer costs in the vacation reserve become opt-in, per business.
 *
 * `2026-12-21T12-00-00.salaries-leave-days` added the employer's costs on vacation pay (Bituach
 * Leumi, pension, severance, training fund) to every business's reserve by default. Until then the
 * reserve was the vacation pay alone, and the amounts accountants approved were made that way, so
 * adding the costs unasked would move every business's next reserve. A business now turns them on:
 *
 * - `vacation_reserve_include_employer_costs` false (the default): vacation pay only.
 * - true, with `vacation_reserve_employer_cost_rate` null or 0: each employee's own rate, derived
 *   from their December salary record.
 * - true, with a rate above 0: that flat rate for every employee.
 *
 * Can run twice. The migrator runs forward only. To roll back by hand:
 * ```sql
 * ALTER TABLE accounter_schema.businesses_admin
 *   DROP COLUMN IF EXISTS vacation_reserve_include_employer_costs;
 * ```
 */
export default {
  name: '2026-12-21T12-30-00.vacation-reserve-employer-costs-opt-in.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.businesses_admin
      ADD COLUMN IF NOT EXISTS vacation_reserve_include_employer_costs boolean NOT NULL DEFAULT false;

    COMMENT ON COLUMN accounter_schema.businesses_admin.vacation_reserve_include_employer_costs IS
      'Add the employer costs on vacation pay (Bituach Leumi, pension, severance, training fund) to the vacation reserve. False: vacation pay only.';
    COMMENT ON COLUMN accounter_schema.businesses_admin.vacation_reserve_employer_cost_rate IS
      'Employer costs added to the vacation reserve, in percent of the vacation pay, for every employee, when vacation_reserve_include_employer_costs is true. Null or 0: derived per employee from the December salary record.';
  `,
} satisfies MigrationExecutor;
