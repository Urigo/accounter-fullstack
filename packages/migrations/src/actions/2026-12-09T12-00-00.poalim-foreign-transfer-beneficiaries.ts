import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The saved beneficiaries of a Bank Hapoalim account's foreign transfers
 * (`foreign-trade/beneficiaries`), one row per beneficiary: the payees the account keeps on file to
 * send money to, with their account (IBAN), bank and country.
 *
 * A transfer order names the saved beneficiary it paid (`poalim_foreign_transfer_orders.
 * beneficiary_id`). `business_id` is the business that beneficiary is in the directory: set by a
 * person, or filled from the counterparties of the transfers already made to it. Once set, every
 * later transfer to the beneficiary gets that business as its counterparty, including the first
 * one after the beneficiary was saved. The scraper never writes `business_id`.
 *
 * RLS follows `2026-12-08T12-00-00.poalim-foreign-transfer-orders`.
 */
export default {
  name: '2026-12-09T12-00-00.poalim-foreign-transfer-beneficiaries.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.poalim_foreign_transfer_beneficiaries (
      id                              UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id                        UUID        NOT NULL
                                                  REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,

      -- the account the beneficiary is saved on
      bank_number                     INTEGER     NOT NULL,
      branch_number                   INTEGER     NOT NULL,
      account_number                  INTEGER     NOT NULL,

      beneficiary_id                  TEXT        NOT NULL,
      beneficiary_extension_id        TEXT        NOT NULL DEFAULT '',
      name                            TEXT        NOT NULL,
      type_code                       INTEGER,
      type_description                TEXT,
      relationship_code               INTEGER,
      relationship_description        TEXT,
      country                         TEXT,
      beneficiary_account             TEXT,
      bank_name                       TEXT,
      bank_id                         TEXT,
      bank_country                    TEXT,
      last_transfer_date              DATE,

      raw                             JSONB       NOT NULL,

      -- the business this beneficiary is; never written by the scraper
      business_id                     UUID
                                      REFERENCES accounter_schema.businesses (id) ON DELETE SET NULL,

      created_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT poalim_foreign_transfer_beneficiaries_natural_key
        UNIQUE (owner_id, bank_number, branch_number, account_number, beneficiary_id, beneficiary_extension_id)
    );

    COMMENT ON TABLE accounter_schema.poalim_foreign_transfer_beneficiaries IS
      'Bank Hapoalim saved beneficiaries of foreign transfers, and the business each one is';

    CREATE INDEX IF NOT EXISTS poalim_foreign_transfer_beneficiaries_owner_id_idx
      ON accounter_schema.poalim_foreign_transfer_beneficiaries (owner_id);

    ALTER TABLE accounter_schema.poalim_foreign_transfer_beneficiaries ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.poalim_foreign_transfer_beneficiaries FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.poalim_foreign_transfer_beneficiaries;
    CREATE POLICY tenant_isolation ON accounter_schema.poalim_foreign_transfer_beneficiaries
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.poalim_foreign_transfer_beneficiaries;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.poalim_foreign_transfer_beneficiaries
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.poalim_foreign_transfer_beneficiaries;
    CREATE POLICY tenant_isolation_update ON accounter_schema.poalim_foreign_transfer_beneficiaries
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
