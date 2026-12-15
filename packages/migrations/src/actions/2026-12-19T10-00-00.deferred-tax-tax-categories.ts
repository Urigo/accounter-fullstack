import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Two admin context settings for deferred taxes, booked by the year-end tax expenses charge:
 *
 * - `deferred_tax_asset_tax_category_id`: deferred taxes receivable, the balance sheet side. A tax
 *   loss year debits it with the negative tax of the year, and a later profitable year credits it as
 *   the carried loss is used.
 * - `deferred_tax_expenses_tax_category_id`: deferred tax expenses, the profit and loss side, on the
 *   same sort code as the tax expenses.
 *
 * Both are optional, so they stay outside `businesses_admin_admin_context_complete`.
 *
 * To roll back:
 * ```sql
 * ALTER TABLE accounter_schema.businesses_admin
 *   DROP COLUMN IF EXISTS deferred_tax_asset_tax_category_id,
 *   DROP COLUMN IF EXISTS deferred_tax_expenses_tax_category_id;
 * ```
 */
export default {
  name: '2026-12-19T10-00-00.deferred-tax-tax-categories.sql',
  run: ({ sql }) => sql`
ALTER TABLE accounter_schema.businesses_admin
  ADD COLUMN IF NOT EXISTS deferred_tax_asset_tax_category_id UUID
    REFERENCES accounter_schema.tax_categories (id),
  ADD COLUMN IF NOT EXISTS deferred_tax_expenses_tax_category_id UUID
    REFERENCES accounter_schema.tax_categories (id);
`,
} satisfies MigrationExecutor;
