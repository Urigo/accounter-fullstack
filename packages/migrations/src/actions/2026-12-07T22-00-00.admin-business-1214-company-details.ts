import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Adds the company details form 1214 reports and `businesses` does not hold to `businesses_admin`,
 * so they are kept once instead of being typed into each year's 1214 profile:
 * - `fax`: the company fax number, as typed (the report parses it as an Israeli number).
 * - `occupation_description`: the company's line of business (תיאור העיסוק), free text.
 * - `mailing_address`: the mailing address, when it differs from the business address.
 * - `books_address`: where the books are kept, when it differs from the business address.
 *
 * All four are nullable and have no default; NULL means not set. A value saved in a year's 1214
 * profile still wins over these.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.businesses_admin DROP COLUMN IF EXISTS fax,
 * DROP COLUMN IF EXISTS occupation_description, DROP COLUMN IF EXISTS mailing_address,
 * DROP COLUMN IF EXISTS books_address;`
 */
export default {
  name: '2026-12-07T22-00-00.admin-business-1214-company-details.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.businesses_admin
      ADD COLUMN IF NOT EXISTS fax TEXT NULL,
      ADD COLUMN IF NOT EXISTS occupation_description TEXT NULL,
      ADD COLUMN IF NOT EXISTS mailing_address TEXT NULL,
      ADD COLUMN IF NOT EXISTS books_address TEXT NULL;

    COMMENT ON COLUMN accounter_schema.businesses_admin.fax IS
      'Company fax number as typed; form 1214 parses it as an Israeli number';
    COMMENT ON COLUMN accounter_schema.businesses_admin.occupation_description IS
      'The company''s line of business (תיאור העיסוק), free text';
    COMMENT ON COLUMN accounter_schema.businesses_admin.mailing_address IS
      'Mailing address, when it differs from the business address';
    COMMENT ON COLUMN accounter_schema.businesses_admin.books_address IS
      'Address where the books are kept, when it differs from the business address';
  `,
} satisfies MigrationExecutor;
