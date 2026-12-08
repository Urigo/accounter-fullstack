import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * One business start date, and the dead `businesses_admin` columns dropped (#5229, step 1 of 3).
 *
 * The date a business started was stored three times:
 * - `businesses_admin.registration_date`: what `AdminBusiness.registrationDate` reads, and what
 *   `updateAdminBusiness` has written since #5206.
 * - `businesses_admin.business_registration_start_date`: what `updateAdminBusiness` wrote until
 *   #5206, while nothing read it.
 * - `user_context.date_established`: set at onboarding and read by the annual audit.
 *
 * `registration_date` is the one kept. Each admin business gets the first of these that is set:
 * `business_registration_start_date` (a user's edit that never showed), then `date_established`,
 * then the current `registration_date`. A business whose dates disagree gets an audit log entry,
 * action `BUSINESS_START_DATE_MERGED`, holding all three values and the one kept, and is listed in
 * the migration's output. Nothing is lost: a wrong pick is corrected from that entry.
 *
 * An owner with a `user_context` row and no `businesses_admin` row gets one first, so that its
 * `date_established` has somewhere to go.
 *
 * It then drops:
 * - `businesses_admin.business_registration_start_date` and `user_context.date_established`.
 * - `businesses_admin` columns that nothing has read since they moved off `businesses`, some of
 *   which may hold plaintext credentials: `password`, `username_vat_website`,
 *   `website_login_screenshot`, `wizcloud_token`, `wizcloud_company_id`, `tax_siduri_number_2021`,
 *   `tax_siduri_number_2022`, `pinkas_social_security_2021`, `pinkas_social_security_2022`,
 *   `tax_pinkas_number_2020`, `nikuim`, `advance_tax_rate` (superseded by `advance_tax_rates`) and
 *   `vat_report_cadence`. `tax_nikuim_pinkas_number` stays: forms 1214 and 6111 read it.
 *
 * The migrator runs forward only. A rollback can restore the columns, not their dropped values:
 * ```sql
 * ALTER TABLE accounter_schema.user_context ADD COLUMN IF NOT EXISTS date_established DATE;
 * UPDATE accounter_schema.user_context uc SET date_established = ba.registration_date
 *   FROM accounter_schema.businesses_admin ba WHERE ba.id = uc.owner_id;
 * ALTER TABLE accounter_schema.businesses_admin
 *   ADD COLUMN IF NOT EXISTS business_registration_start_date DATE,
 *   ADD COLUMN IF NOT EXISTS password TEXT, ADD COLUMN IF NOT EXISTS username_vat_website TEXT,
 *   ADD COLUMN IF NOT EXISTS website_login_screenshot TEXT,
 *   ADD COLUMN IF NOT EXISTS wizcloud_token TEXT, ADD COLUMN IF NOT EXISTS wizcloud_company_id TEXT,
 *   ADD COLUMN IF NOT EXISTS tax_siduri_number_2021 TEXT,
 *   ADD COLUMN IF NOT EXISTS tax_siduri_number_2022 TEXT,
 *   ADD COLUMN IF NOT EXISTS pinkas_social_security_2021 TEXT,
 *   ADD COLUMN IF NOT EXISTS pinkas_social_security_2022 TEXT,
 *   ADD COLUMN IF NOT EXISTS tax_pinkas_number_2020 TEXT, ADD COLUMN IF NOT EXISTS nikuim TEXT,
 *   ADD COLUMN IF NOT EXISTS advance_tax_rate REAL,
 *   ADD COLUMN IF NOT EXISTS vat_report_cadence INTEGER;
 * ```
 */
export default {
  name: '2026-12-12T09-00-00.one-business-start-date.sql',
  run: async ({ connection }) => {
    // The data steps run with no tenant session, so FORCE RLS would hide every row from them.
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin NO FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.user_context NO FORCE ROW LEVEL SECURITY
    `);

    const addedAdminBusinesses = await connection.query(sql.unsafe`
      INSERT INTO accounter_schema.businesses_admin (id, owner_id)
      SELECT uc.owner_id, uc.owner_id
      FROM accounter_schema.user_context uc
      ON CONFLICT (id) DO NOTHING
    `);
    if (addedAdminBusinesses.rowCount > 0) {
      console.log(
        `Added a businesses_admin row for ${addedAdminBusinesses.rowCount} owner(s) that had only a user_context row.`,
      );
    }

    const conflicts = (await connection.any(
      sql.unsafe`
        WITH dates AS (
          SELECT
            ba.id,
            ba.registration_date,
            ba.business_registration_start_date,
            uc.date_established
          FROM accounter_schema.businesses_admin ba
          LEFT JOIN accounter_schema.user_context uc ON uc.owner_id = ba.id
        )
        INSERT INTO accounter_schema.audit_logs (business_id, action, entity, entity_id, details)
        SELECT
          d.id,
          'BUSINESS_START_DATE_MERGED',
          'businesses_admin',
          d.id::text,
          jsonb_build_object(
            'migration', '2026-12-12T09-00-00.one-business-start-date',
            'kept', COALESCE(d.business_registration_start_date, d.date_established, d.registration_date),
            'businesses_admin.business_registration_start_date', d.business_registration_start_date,
            'user_context.date_established', d.date_established,
            'businesses_admin.registration_date', d.registration_date
          )
        FROM dates d
        WHERE (
          SELECT count(DISTINCT v)
          FROM unnest(ARRAY[
            d.business_registration_start_date,
            d.date_established,
            d.registration_date
          ]) AS v
        ) > 1
        RETURNING business_id, details
      `,
    )) as ReadonlyArray<{ business_id: string; details: Record<string, unknown> }>;
    for (const conflict of conflicts) {
      console.warn(
        `Admin business ${conflict.business_id} had different start dates; kept the first set of business_registration_start_date, date_established, registration_date: ${JSON.stringify(conflict.details)}`,
      );
    }

    await connection.query(sql.unsafe`
      UPDATE accounter_schema.businesses_admin ba
      SET registration_date = merged.start_date
      FROM (
        SELECT
          ba2.id,
          COALESCE(
            ba2.business_registration_start_date,
            uc.date_established,
            ba2.registration_date
          ) AS start_date
        FROM accounter_schema.businesses_admin ba2
        LEFT JOIN accounter_schema.user_context uc ON uc.owner_id = ba2.id
      ) merged
      WHERE merged.id = ba.id
        AND merged.start_date IS DISTINCT FROM ba.registration_date
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.user_context
        DROP COLUMN IF EXISTS date_established
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin
        DROP COLUMN IF EXISTS business_registration_start_date,
        DROP COLUMN IF EXISTS password,
        DROP COLUMN IF EXISTS username_vat_website,
        DROP COLUMN IF EXISTS website_login_screenshot,
        DROP COLUMN IF EXISTS wizcloud_token,
        DROP COLUMN IF EXISTS wizcloud_company_id,
        DROP COLUMN IF EXISTS tax_siduri_number_2021,
        DROP COLUMN IF EXISTS tax_siduri_number_2022,
        DROP COLUMN IF EXISTS pinkas_social_security_2021,
        DROP COLUMN IF EXISTS pinkas_social_security_2022,
        DROP COLUMN IF EXISTS tax_pinkas_number_2020,
        DROP COLUMN IF EXISTS nikuim,
        DROP COLUMN IF EXISTS advance_tax_rate,
        DROP COLUMN IF EXISTS vat_report_cadence
    `);

    await connection.query(sql.unsafe`
      COMMENT ON COLUMN accounter_schema.businesses_admin.registration_date IS
        'The date the business started (registered or established). The one start date: AdminBusiness.registrationDate and AdminContext.dateEstablished both read and write it.'
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.user_context FORCE ROW LEVEL SECURITY
    `);
  },
} satisfies MigrationExecutor;
