import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Securities are held in two groups, Marketable and Long-Term Investments, under separate tax
 * categories. Each security says which group it is in (`is_tradable`: Marketable when true), and
 * the securities financial account keeps a Long-Term Investments tax category per currency next to
 * its usual (Marketable) one. Both are set by hand; every security starts as Marketable.
 */
export default {
  name: '2026-12-10T18-00-00.securities-tradability.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.businesses_securities
      ADD COLUMN IF NOT EXISTS is_tradable BOOLEAN NOT NULL DEFAULT TRUE;

    COMMENT ON COLUMN accounter_schema.businesses_securities.is_tradable IS
      'Marketable (true) or Long-Term Investments (false): picks which of its securities account''s tax categories the holding is booked to. Set by hand';

    ALTER TABLE accounter_schema.financial_accounts_tax_categories
      ADD COLUMN IF NOT EXISTS non_tradable_tax_category_id UUID
        CONSTRAINT financial_accounts_tax_categories_non_tradable_tax_categories_id_fk
          REFERENCES accounter_schema.tax_categories;

    COMMENT ON COLUMN accounter_schema.financial_accounts_tax_categories.non_tradable_tax_category_id IS
      'Securities accounts only: the tax category of Long-Term Investments holdings in this currency; tax_category_id holds the Marketable ones';
  `,
} satisfies MigrationExecutor;
