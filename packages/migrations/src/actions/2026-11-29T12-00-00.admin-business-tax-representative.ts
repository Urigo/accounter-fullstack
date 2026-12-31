import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Adds the tenant's Tax Authority contact details to `businesses_admin`, printed on forms such as
 * 1342 (depreciation):
 * - `tax_assessing_office`: the assessing office (משרד פקיד השומה), free text.
 * - `tax_representative_name`: the CPA representing the business (שם המייצג).
 * - `tax_representative_license`: the CPA's licence number (מ.ר.), kept as text.
 *
 * All three are nullable and have no default; NULL means not set.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.businesses_admin DROP COLUMN IF EXISTS tax_assessing_office,
 * DROP COLUMN IF EXISTS tax_representative_name, DROP COLUMN IF EXISTS tax_representative_license;`
 */
export default {
  name: '2026-11-29T12-00-00.admin-business-tax-representative.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.businesses_admin
      ADD COLUMN IF NOT EXISTS tax_assessing_office TEXT NULL,
      ADD COLUMN IF NOT EXISTS tax_representative_name TEXT NULL,
      ADD COLUMN IF NOT EXISTS tax_representative_license TEXT NULL;

    COMMENT ON COLUMN accounter_schema.businesses_admin.tax_assessing_office IS
      'The tax assessing office (משרד פקיד השומה) the business reports to, free text';
    COMMENT ON COLUMN accounter_schema.businesses_admin.tax_representative_name IS
      'Name of the CPA representing the business before the Tax Authority';
    COMMENT ON COLUMN accounter_schema.businesses_admin.tax_representative_license IS
      'Licence number (מ.ר.) of the CPA representing the business';
  `,
} satisfies MigrationExecutor;
