import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `charge_prior_period_adjustments`: the charges whose income or expense belongs to an earlier tax
 * year than the one it is booked in, because the earlier year was already locked or reported. The
 * tax computation takes the income or expense of such a charge out of the taxable income of the
 * year it is booked in, on a line of its own ("prior-period adjustments").
 *
 * - The mark is on the charge, not on its ledger records: generating the ledger again replaces the
 *   records, and the mark has to survive that.
 * - One row per marked charge. No row means the charge belongs to the year it is booked in.
 * - The table starts empty: no year's tax changes until a charge is marked.
 * - Deleting a charge deletes its mark.
 *
 * Row-level security is the tenant one of `2026-12-28T12-00-00.depreciation-category-accounts`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.charge_prior_period_adjustments;`
 */
export default {
  name: '2026-12-31T14-30-00.charge-prior-period-adjustments.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.charge_prior_period_adjustments (
      charge_id       UUID        NOT NULL
                      CONSTRAINT charge_prior_period_adjustments_pk PRIMARY KEY
                      CONSTRAINT charge_prior_period_adjustments_charge_id_fk
                        REFERENCES accounter_schema.charges (id) ON DELETE CASCADE,
      owner_id        UUID        NOT NULL
                      CONSTRAINT charge_prior_period_adjustments_owner_id_fk
                        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      belongs_to_year INT         NOT NULL
                      CONSTRAINT charge_prior_period_adjustments_year_check
                        CHECK (belongs_to_year BETWEEN 2000 AND 2100),
      created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS charge_prior_period_adjustments_owner_id_idx
      ON accounter_schema.charge_prior_period_adjustments (owner_id);

    COMMENT ON TABLE accounter_schema.charge_prior_period_adjustments IS
      'Charges whose income or expense belongs to an earlier tax year than the one it is booked in';
    COMMENT ON COLUMN accounter_schema.charge_prior_period_adjustments.belongs_to_year IS
      'The tax year the income or expense belongs to. What the charge books in later years is taken out of their taxable income';

    DROP TRIGGER IF EXISTS update_charge_prior_period_adjustments_updated_at
      ON accounter_schema.charge_prior_period_adjustments;
    CREATE TRIGGER update_charge_prior_period_adjustments_updated_at
      BEFORE UPDATE
      ON accounter_schema.charge_prior_period_adjustments
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.charge_prior_period_adjustments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.charge_prior_period_adjustments FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.charge_prior_period_adjustments;
    CREATE POLICY tenant_isolation ON accounter_schema.charge_prior_period_adjustments
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.charge_prior_period_adjustments;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.charge_prior_period_adjustments
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.charge_prior_period_adjustments;
    CREATE POLICY tenant_isolation_update ON accounter_schema.charge_prior_period_adjustments
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
