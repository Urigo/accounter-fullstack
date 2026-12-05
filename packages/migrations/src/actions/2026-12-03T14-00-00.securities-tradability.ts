import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Tradable (סחיר) and non-tradable (לא סחיר) securities are held under separate tax categories.
 * Each security says which it is, and the securities financial account keeps a non-tradable tax
 * category per currency next to its usual (tradable) one. Both are set by hand; every security
 * starts as tradable.
 */
export default {
  name: '2026-12-03T14-00-00.securities-tradability.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.businesses_securities
      ADD COLUMN IF NOT EXISTS is_tradable BOOLEAN NOT NULL DEFAULT TRUE;

    COMMENT ON COLUMN accounter_schema.businesses_securities.is_tradable IS
      'Tradable (סחיר) or not: picks which of its securities account''s tax categories the holding is booked to. Set by hand';

    ALTER TABLE accounter_schema.financial_accounts_tax_categories
      ADD COLUMN IF NOT EXISTS non_tradable_tax_category_id UUID
        CONSTRAINT financial_accounts_tax_categories_non_tradable_tax_categories_id_fk
          REFERENCES accounter_schema.tax_categories;

    COMMENT ON COLUMN accounter_schema.financial_accounts_tax_categories.non_tradable_tax_category_id IS
      'Securities accounts only: the tax category of non-tradable (לא סחיר) holdings in this currency; tax_category_id holds the tradable ones';
  `,
} satisfies MigrationExecutor;
