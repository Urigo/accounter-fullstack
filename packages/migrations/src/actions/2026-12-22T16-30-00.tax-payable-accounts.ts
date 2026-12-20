import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The accounts that together make up the corporate tax payable of a business.
 *
 * The year's tax is credited to the tax authority (`tax_business_id`), and so are the advances and
 * the payments of earlier years' balances. A business may keep part of the balance on other
 * accounts, such as a tax category for return balances, fines or linkage. The tax payable
 * roll-forward of the annual audit (step 13) nets these accounts.
 *
 * - null (the default): every account on the tax authority's sort code, the balance-sheet line.
 * - otherwise: exactly the listed businesses and tax categories.
 *
 * Can run twice. The migrator runs forward only. To roll back by hand:
 * ```sql
 * ALTER TABLE accounter_schema.businesses_admin DROP COLUMN IF EXISTS tax_payable_account_ids;
 * ```
 */
export default {
  name: '2026-12-22T16-30-00.tax-payable-accounts.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.businesses_admin
      ADD COLUMN IF NOT EXISTS tax_payable_account_ids uuid[];

    COMMENT ON COLUMN accounter_schema.businesses_admin.tax_payable_account_ids IS
      'The businesses and tax categories that together make up the corporate tax payable, when not every account on the sort code of the tax authority. Null: that sort code.';
  `,
} satisfies MigrationExecutor;
