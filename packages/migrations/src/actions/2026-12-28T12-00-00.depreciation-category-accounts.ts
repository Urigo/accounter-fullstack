import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `depreciation_category_accounts`: which accumulated depreciation account a business books a
 * depreciation category (an asset group) to, from a tax year on. Form 6111 and the financial
 * statements report accumulated depreciation per asset group, so each group needs an account of
 * its own.
 *
 * - One row per business, category and first tax year. The row in force for a year is the one
 *   with the latest `effective_from_year` that is not after it. With no such row the business's
 *   one accumulated depreciation account (`businesses_admin`) is used, as before this table.
 * - `accumulated_depreciation_tax_category_id` NULL means: from this year on, back to the
 *   business's one account. It ends a mapping without touching the rows of earlier years.
 * - Depreciation categories are shared by all businesses, so the mapping is keyed by owner. A
 *   category that any business has a row for cannot be deleted (no ON DELETE action): deleting it
 *   would otherwise remove every business's rows, locked years included, with no trace.
 * - A tax category in use here cannot be deleted either; a merge of tax categories repoints the
 *   rows (`replaceTaxCategories`).
 * - The table starts empty: nothing changes for a business until it saves a row.
 * - The foreign keys are declared with the table, which is new and empty, so there are no rows to
 *   validate (FORCE row-level security hides them from the table's owner).
 *
 * Row-level security is the tenant one of `2026-12-22T12-00-00.shaam-6111-settings`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.depreciation_category_accounts;`
 */
export default {
  name: '2026-12-28T12-00-00.depreciation-category-accounts.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.depreciation_category_accounts (
      owner_id            UUID        NOT NULL
                          CONSTRAINT depreciation_category_accounts_owner_id_fk
                            REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      category_id         UUID        NOT NULL
                          CONSTRAINT depreciation_category_accounts_category_id_fk
                            REFERENCES accounter_schema.depreciation_categories (id),
      effective_from_year INT         NOT NULL
                          CONSTRAINT depreciation_category_accounts_year_check
                            CHECK (effective_from_year BETWEEN 2000 AND 2100),
      accumulated_depreciation_tax_category_id UUID
                          CONSTRAINT depreciation_category_accounts_accumulated_fk
                            REFERENCES accounter_schema.tax_categories (id),
      created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT depreciation_category_accounts_pk
        PRIMARY KEY (owner_id, category_id, effective_from_year)
    );

    COMMENT ON TABLE accounter_schema.depreciation_category_accounts IS
      'The accumulated depreciation account a business books a depreciation category to, from a tax year on';
    COMMENT ON COLUMN accounter_schema.depreciation_category_accounts.effective_from_year IS
      'The first tax year the row applies to; it applies until a later row of the same business and category';
    COMMENT ON COLUMN accounter_schema.depreciation_category_accounts.accumulated_depreciation_tax_category_id IS
      'The accumulated depreciation account of the category. NULL takes the one account of the business admin context';

    DROP TRIGGER IF EXISTS update_depreciation_category_accounts_updated_at
      ON accounter_schema.depreciation_category_accounts;
    CREATE TRIGGER update_depreciation_category_accounts_updated_at
      BEFORE UPDATE
      ON accounter_schema.depreciation_category_accounts
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.depreciation_category_accounts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.depreciation_category_accounts FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.depreciation_category_accounts;
    CREATE POLICY tenant_isolation ON accounter_schema.depreciation_category_accounts
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.depreciation_category_accounts;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.depreciation_category_accounts
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.depreciation_category_accounts;
    CREATE POLICY tenant_isolation_update ON accounter_schema.depreciation_category_accounts
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
