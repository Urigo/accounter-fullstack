import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * An admin context setting: the retained earnings account (יתרת עודפים), a balance sheet tax
 * category in equity. Reports that open profit and loss accounts at zero put the result of the
 * earlier years on it; the uniform format export is the first to read it.
 *
 * Optional, so it stays outside `businesses_admin_admin_context_complete`.
 *
 * To roll back:
 * ```sql
 * ALTER TABLE accounter_schema.businesses_admin
 *   DROP COLUMN IF EXISTS retained_earnings_tax_category_id;
 * ```
 */
export default {
  name: '2026-12-27T12-00-00.retained-earnings-tax-category.sql',
  run: ({ sql }) => sql`
ALTER TABLE accounter_schema.businesses_admin
  ADD COLUMN IF NOT EXISTS retained_earnings_tax_category_id UUID
    REFERENCES accounter_schema.tax_categories (id);
`,
} satisfies MigrationExecutor;
