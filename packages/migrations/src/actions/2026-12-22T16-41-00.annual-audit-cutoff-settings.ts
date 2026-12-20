import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The thresholds of the annual audit's cut-off and accruals step, per business. Without a row the
 * defaults below apply. They are stored, not passed by the caller, so the step's status comes from
 * one rule that every screen shares.
 *
 * - `swing_ratio` and `swing_minimum_amount`: an accrual account's balance moving by more than both
 *   (a share of last year's balance, and an amount in the local currency) is a swing to explain.
 * - `months_after_year_end`: how many months after year end are searched for bills that may belong
 *   to the year.
 * - `materiality_amount`: in the local currency. A bill with no stated period, or a closing-year
 *   share, below it is listed but does not hold the step back.
 *
 * Tenant isolation is the same as `2026-12-20T10-02-00.rls-discussion-tables.ts`: reads follow the
 * request's business scope, writes are pinned to the single write-target business.
 */
export default {
  name: '2026-12-22T16-41-00.annual-audit-cutoff-settings.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      CREATE TABLE IF NOT EXISTS accounter_schema.annual_audit_cutoff_settings
      (
          owner_id              uuid                      NOT NULL
              CONSTRAINT annual_audit_cutoff_settings_pk PRIMARY KEY
              CONSTRAINT annual_audit_cutoff_settings_owner_fk
                  REFERENCES accounter_schema.businesses,
          swing_ratio           numeric     DEFAULT 0.5   NOT NULL
              CONSTRAINT annual_audit_cutoff_settings_swing_ratio_check CHECK (swing_ratio >= 0),
          swing_minimum_amount  numeric     DEFAULT 10000 NOT NULL
              CONSTRAINT annual_audit_cutoff_settings_swing_minimum_check
                  CHECK (swing_minimum_amount >= 0),
          months_after_year_end integer     DEFAULT 2     NOT NULL
              CONSTRAINT annual_audit_cutoff_settings_months_check
                  CHECK (months_after_year_end BETWEEN 1 AND 12),
          materiality_amount    numeric     DEFAULT 5000  NOT NULL
              CONSTRAINT annual_audit_cutoff_settings_materiality_check
                  CHECK (materiality_amount >= 0),
          updated_at            timestamptz DEFAULT now() NOT NULL
      )
    `);
    await connection.query(sql.unsafe`
      COMMENT ON TABLE accounter_schema.annual_audit_cutoff_settings IS
        'Thresholds of the annual audit cut-off and accruals step, per business; without a row the column defaults apply'
    `);
    await connection.query(sql.unsafe`
      DROP TRIGGER IF EXISTS set_updated_at ON accounter_schema.annual_audit_cutoff_settings
    `);
    await connection.query(sql.unsafe`
      CREATE TRIGGER set_updated_at
          BEFORE UPDATE
          ON accounter_schema.annual_audit_cutoff_settings
          FOR EACH ROW
      EXECUTE FUNCTION accounter_schema.update_general_updated_at()
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.annual_audit_cutoff_settings ENABLE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.annual_audit_cutoff_settings FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.annual_audit_cutoff_settings
    `);
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation ON accounter_schema.annual_audit_cutoff_settings
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id())
    `);
    for (const command of ['delete', 'update'] as const) {
      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS ${sql.identifier([`tenant_isolation_${command}`])} ON accounter_schema.annual_audit_cutoff_settings`,
      );
    }
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation_delete ON accounter_schema.annual_audit_cutoff_settings
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id())
    `);
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation_update ON accounter_schema.annual_audit_cutoff_settings
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id())
    `);
  },
} satisfies MigrationExecutor;
