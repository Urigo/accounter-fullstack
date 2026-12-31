import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * SHAAM 6111 settings that the ledger can't supply (issue #5091). Facts other forms share keep one
 * home: the business description and the company numbers come from the company identity, the
 * currency from the admin context, and whether the company applies accounting standards or is a
 * partner in a partnership from the year's 1214 declarations (882, 876).
 *
 * - `businesses_admin` columns that describe the business, not the year: `industry_code` (4
 *   digits, מספר ענף), `business_type`, `reporting_method`, `accounting_method` and
 *   `accounting_system`, holding the GraphQL enum values of the 6111 header. NULL means not set.
 * - `businesses_admin.donations_tax_category_id`: the admin-context tax category whose expenses
 *   are donations (6111 tax-adjustment line 183). All these columns are optional, so they stay out
 *   of the CHECK `businesses_admin_admin_context_complete`.
 * - `shaam6111_settings`: per business and tax year, the 6111-only header fields (the audit
 *   opinion, amounts in thousands, the IFRS option and year, the partnership count and profit
 *   share) and manual amounts for tax-adjustment lines. A field left unset for a year is taken
 *   from the latest earlier year that sets it, except the audit opinion, which is set every year.
 *
 * RLS follows `2026-10-21T14-00-00.charges-securities-executions`.
 */
export default {
  name: '2026-12-22T12-00-00.shaam-6111-settings.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.shaam6111_settings (
      owner_id                 UUID        NOT NULL
                               CONSTRAINT shaam6111_settings_owner_id_fk
                                 REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year                     SMALLINT    NOT NULL,
      header                   JSONB       NOT NULL DEFAULT '{}'::jsonb,
      tax_adjustment_overrides JSONB       NOT NULL DEFAULT '{}'::jsonb,
      created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT shaam6111_settings_pk PRIMARY KEY (owner_id, year)
    );

    COMMENT ON TABLE accounter_schema.shaam6111_settings IS
      'SHAAM 6111 header settings and manual tax-adjustment amounts, per business and tax year';

    DROP TRIGGER IF EXISTS update_shaam6111_settings_updated_at
      ON accounter_schema.shaam6111_settings;
    CREATE TRIGGER update_shaam6111_settings_updated_at
      BEFORE UPDATE
      ON accounter_schema.shaam6111_settings
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.shaam6111_settings ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.shaam6111_settings FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.shaam6111_settings;
    CREATE POLICY tenant_isolation ON accounter_schema.shaam6111_settings
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.shaam6111_settings;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.shaam6111_settings
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.shaam6111_settings;
    CREATE POLICY tenant_isolation_update ON accounter_schema.shaam6111_settings
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    ALTER TABLE accounter_schema.businesses_admin
      ADD COLUMN IF NOT EXISTS donations_tax_category_id UUID NULL
        REFERENCES accounter_schema.tax_categories (id),
      ADD COLUMN IF NOT EXISTS industry_code TEXT NULL,
      ADD COLUMN IF NOT EXISTS business_type TEXT NULL,
      ADD COLUMN IF NOT EXISTS reporting_method TEXT NULL,
      ADD COLUMN IF NOT EXISTS accounting_method TEXT NULL,
      ADD COLUMN IF NOT EXISTS accounting_system TEXT NULL;

    COMMENT ON COLUMN accounter_schema.businesses_admin.industry_code IS
      'Industry code (מספר ענף), 4 digits, printed on form 6111';
    COMMENT ON COLUMN accounter_schema.businesses_admin.business_type IS
      'Business type of form 6111 (GraphQL enum BusinessType)';
    COMMENT ON COLUMN accounter_schema.businesses_admin.reporting_method IS
      'Reporting method of form 6111 (GraphQL enum ReportingMethod)';
    COMMENT ON COLUMN accounter_schema.businesses_admin.accounting_method IS
      'Accounting method of form 6111 (GraphQL enum AccountingMethod)';
    COMMENT ON COLUMN accounter_schema.businesses_admin.accounting_system IS
      'Accounting system of form 6111 (GraphQL enum AccountingSystem)';
  `,
} satisfies MigrationExecutor;
