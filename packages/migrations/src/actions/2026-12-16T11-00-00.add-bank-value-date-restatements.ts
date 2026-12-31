import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Value dates the bank restated on a row whose charge already had a ledger, or that fell on or
 * before the ledger lock.
 *
 * Bank Hapoalim restates the value date of a securities execution as it settles, and ingestion
 * stores the new one. The ledger records already built from the old one stay as they were, so the
 * charge shows the restatement until its ledger is built again after it (a ledger record updated
 * after `detected_at`) or someone dismisses it.
 */
export default {
  name: '2026-12-16T11-00-00.add-bank-value-date-restatements.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.bank_value_date_restatements (
      id               UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id         UUID        NOT NULL
                                   REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      charge_id        UUID        NOT NULL
                                   REFERENCES accounter_schema.charges (id) ON DELETE CASCADE,
      source_row_id    UUID        NOT NULL,
      old_value_date   DATE,
      new_value_date   DATE,
      ledger_built     BOOLEAN     NOT NULL,
      in_locked_period BOOLEAN     NOT NULL,
      detected_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      dismissed_at     TIMESTAMPTZ,
      UNIQUE NULLS NOT DISTINCT (source_row_id, old_value_date, new_value_date)
    );

    CREATE INDEX IF NOT EXISTS bank_value_date_restatements_charge_id_index
      ON accounter_schema.bank_value_date_restatements (charge_id);
    CREATE INDEX IF NOT EXISTS bank_value_date_restatements_owner_id_index
      ON accounter_schema.bank_value_date_restatements (owner_id);

    ALTER TABLE accounter_schema.bank_value_date_restatements ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.bank_value_date_restatements FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.bank_value_date_restatements;
    CREATE POLICY tenant_isolation ON accounter_schema.bank_value_date_restatements
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.bank_value_date_restatements;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.bank_value_date_restatements
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.bank_value_date_restatements;
    CREATE POLICY tenant_isolation_update ON accounter_schema.bank_value_date_restatements
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
