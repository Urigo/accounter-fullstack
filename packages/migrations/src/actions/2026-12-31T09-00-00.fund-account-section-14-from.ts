import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The day section 14 starts to apply to an employee (`section_14_from` of a fund account). Until now
 * an account said only whether section 14 applies. The uniform pension file also asks since when: from
 * the start of employment, or from a later date, which it then has to state.
 *
 * Null keeps the meaning that `section_14` had so far: from the start of employment.
 *
 * Can run twice. The migrator runs forward only. To roll back by hand:
 * ```sql
 * ALTER TABLE accounter_schema.employee_fund_accounts DROP COLUMN IF EXISTS section_14_from;
 * ```
 */
export default {
  name: '2026-12-31T09-00-00.fund-account-section-14-from.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.employee_fund_accounts
      ADD COLUMN IF NOT EXISTS section_14_from date;

    ALTER TABLE accounter_schema.employee_fund_accounts
      DROP CONSTRAINT IF EXISTS employee_fund_accounts_section_14_from_check;
    ALTER TABLE accounter_schema.employee_fund_accounts
      ADD CONSTRAINT employee_fund_accounts_section_14_from_check
        CHECK (section_14_from IS NULL OR section_14);

    COMMENT ON COLUMN accounter_schema.employee_fund_accounts.section_14_from IS
      'The day section 14 starts to apply, when it was agreed after the employment started. Null: from the start of employment, or no section 14.';
  `,
} satisfies MigrationExecutor;
