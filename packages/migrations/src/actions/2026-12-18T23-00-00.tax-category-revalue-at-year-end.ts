import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `tax_categories.revalue_at_year_end`: the year-end exchange revaluation charge also revalues the
 * foreign-currency balance of a tax category that has it, as it does the tax categories of the
 * financial accounts. For balances held in a tax category that is not a financial account, such as
 * credits and deposits held with a supplier in foreign currency. Off by default.
 */
export default {
  name: '2026-12-18T23-00-00.tax-category-revalue-at-year-end.sql',
  run: ({ sql }) => sql`
ALTER TABLE accounter_schema.tax_categories
  ADD COLUMN revalue_at_year_end BOOLEAN NOT NULL DEFAULT FALSE;
`,
} satisfies MigrationExecutor;
