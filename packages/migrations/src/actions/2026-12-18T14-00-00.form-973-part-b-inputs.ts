import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Form 973 Part B inputs (docs/form-973/stage-2.md, PR 12):
 *
 * - `businesses_admin.vc_investment_year`: the year of the venture capital investment of field 4
 *   ("כן, בשנת ____"). NULL means no such investment is recorded.
 * - `employees.rnd_employee`: whether the worker's entire salary is an R&D expense (row 14, "עובדי
 *   מו"פ"). NULL means not stated. The statute counts the employees "אשר מלוא שכרם שולם ונרשם
 *   בדוחות הכספיים שלה כהוצאות מחקר ופיתוח" (section 51כד, definition of "מפעל טכנולוגי מועדף",
 *   paragraph (2)(א)); the flag is the accountant's statement of that. Row 14 is asked for the tax
 *   year only, so a flat flag on the worker is enough: it carries no date range.
 *
 * Both columns are nullable with no default, so existing rows need no backfill.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.businesses_admin DROP COLUMN IF EXISTS vc_investment_year;
 * ALTER TABLE accounter_schema.employees DROP COLUMN IF EXISTS rnd_employee;`
 */
export default {
  name: '2026-12-18T14-00-00.form-973-part-b-inputs.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.businesses_admin
      ADD COLUMN IF NOT EXISTS vc_investment_year INTEGER NULL;

    COMMENT ON COLUMN accounter_schema.businesses_admin.vc_investment_year IS
      'Year of the venture capital investment of form 973 field 4 (at least NIS 8M, activity unchanged since). NULL: none recorded';

    ALTER TABLE accounter_schema.employees
      ADD COLUMN IF NOT EXISTS rnd_employee BOOLEAN NULL;

    COMMENT ON COLUMN accounter_schema.employees.rnd_employee IS
      'Whether the worker''s entire salary is paid and recorded as an R&D expense (form 973 Part B row 14; section 51כד). NULL: not stated. A flat flag suffices because row 14 needs the tax year only';
  `,
} satisfies MigrationExecutor;
