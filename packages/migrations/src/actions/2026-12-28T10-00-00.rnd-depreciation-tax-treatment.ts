import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * A sixth sort code tax treatment, `RND_DEPRECIATION`: depreciation of R&D assets that the books
 * carry inside R&D expenses.
 *
 * The tax computation adds the year's R&D expenses back and deducts a third of three years of
 * them (section 20A). A sort code with this treatment is left out of both: its expense stays in
 * the profit, so it is deducted in its year as depreciation (form 6111 lines 120 / 130).
 *
 * No sort code gets the treatment here, so no report changes. A business sets it on its own R&D
 * depreciation sort code from the tax year its filing changes (`sort_code_classification_history`,
 * 2026-12-26T10-00-00), and the years before keep their depreciation inside R&D for tax.
 *
 * Transactions: the migrator wraps each migration in one, and a value added by
 * `ALTER TYPE ... ADD VALUE` cannot be used until that transaction commits. Nothing here uses it.
 * `IF NOT EXISTS` makes the statement idempotent.
 *
 * The migrator runs forward only, and an enum value cannot be dropped. To roll back by hand, clear
 * the treatment where it is set; the unused value can stay:
 * `UPDATE accounter_schema.sort_codes SET tax_treatment = NULL WHERE tax_treatment = 'RND_DEPRECIATION';
 * UPDATE accounter_schema.sort_code_classification_history SET tax_treatment = NULL
 *   WHERE tax_treatment = 'RND_DEPRECIATION';`
 */
export default {
  name: '2026-12-28T10-00-00.rnd-depreciation-tax-treatment.sql',
  run: ({ sql }) => sql`
ALTER TYPE accounter_schema.sort_code_tax_treatment ADD VALUE IF NOT EXISTS 'RND_DEPRECIATION';

COMMENT ON COLUMN accounter_schema.sort_codes.tax_treatment IS
    'What the sort code means for the tax computation: RESERVES, NONTAXABLE_LINKAGE, REGULAR_RATE_INCOME, BUSINESS_TRIPS, NON_DEDUCTIBLE_RND or RND_DEPRECIATION. NULL: no special treatment.';
`,
} satisfies MigrationExecutor;
