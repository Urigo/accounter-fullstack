import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Three Form 101 facts the payroll calculator can turn into credit points, and a tax profile had
 * no place for:
 *
 * - `sole_parent`: the other parent died or is not registered (Form 101, section ח, item 9).
 * - `child_maintenance_percent`: the employee's share in the cost of children who live with the
 *   other parent (item 10). Null when they do not take part.
 * - `combat_reserve_days_previous_year`: days of reserve duty as a combat soldier in the year before
 *   the tax year (item 16). Null when not stated.
 *
 * Existing profiles keep their meaning: not a sole parent, and the other two not stated.
 *
 * Can run twice. The migrator runs forward only. To roll back by hand:
 * ```sql
 * ALTER TABLE accounter_schema.employee_tax_profiles
 *   DROP COLUMN IF EXISTS sole_parent,
 *   DROP COLUMN IF EXISTS child_maintenance_percent,
 *   DROP COLUMN IF EXISTS combat_reserve_days_previous_year;
 * ```
 */
export default {
  name: '2026-12-24T18-00-00.tax-profile-credit-point-facts.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.employee_tax_profiles
      ADD COLUMN IF NOT EXISTS sole_parent boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS child_maintenance_percent numeric(5, 2)
        CONSTRAINT employee_tax_profiles_child_maintenance_percent_check
          CHECK (child_maintenance_percent BETWEEN 0 AND 100),
      ADD COLUMN IF NOT EXISTS combat_reserve_days_previous_year smallint
        CONSTRAINT employee_tax_profiles_combat_reserve_days_check
          CHECK (combat_reserve_days_previous_year BETWEEN 0 AND 366);

    COMMENT ON COLUMN accounter_schema.employee_tax_profiles.sole_parent IS
      'The other parent of the children died or is not registered (Form 101, section 8, item 9).';
    COMMENT ON COLUMN accounter_schema.employee_tax_profiles.child_maintenance_percent IS
      'The share of the employee, in percent, in the cost of children who live with the other parent. Null: takes no part.';
    COMMENT ON COLUMN accounter_schema.employee_tax_profiles.combat_reserve_days_previous_year IS
      'Days of reserve duty as a combat soldier in the year before tax_year, by the army certificate. Null: not stated.';
  `,
} satisfies MigrationExecutor;
