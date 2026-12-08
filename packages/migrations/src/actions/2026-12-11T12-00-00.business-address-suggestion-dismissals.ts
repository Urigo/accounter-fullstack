import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Bank addresses a person chose not to be offered for a business: the manual automations step that
 * fills business details from bank transfer orders proposes the bank's address when it differs from
 * the business's own, and an "Ignore" there records the proposal here so it is not offered again.
 *
 * `fingerprint` is the proposed address normalized (case, punctuation, word order and zero padding
 * do not matter), so the same address is recognized when the bank writes it a little differently.
 * A different address from the bank is offered again.
 *
 * RLS follows `2026-12-09T12-00-00.poalim-foreign-transfer-beneficiaries`.
 */
export default {
  name: '2026-12-11T12-00-00.business-address-suggestion-dismissals.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.business_address_suggestion_dismissals (
      id            UUID        NOT NULL DEFAULT uuidv7() PRIMARY KEY,
      owner_id      UUID        NOT NULL
                                REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      business_id   UUID        NOT NULL
                                REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      fingerprint   TEXT        NOT NULL,

      -- the proposal as it was shown, for a person to read
      address       TEXT,
      city          TEXT,
      zip_code      TEXT,
      country       TEXT,

      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

      CONSTRAINT business_address_suggestion_dismissals_key
        UNIQUE (owner_id, business_id, fingerprint)
    );

    COMMENT ON TABLE accounter_schema.business_address_suggestion_dismissals IS
      'Bank addresses not to offer again for a business in the manual automations';

    CREATE INDEX IF NOT EXISTS business_address_suggestion_dismissals_owner_id_idx
      ON accounter_schema.business_address_suggestion_dismissals (owner_id);

    ALTER TABLE accounter_schema.business_address_suggestion_dismissals ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.business_address_suggestion_dismissals FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.business_address_suggestion_dismissals;
    CREATE POLICY tenant_isolation ON accounter_schema.business_address_suggestion_dismissals
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.business_address_suggestion_dismissals;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.business_address_suggestion_dismissals
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.business_address_suggestion_dismissals;
    CREATE POLICY tenant_isolation_update ON accounter_schema.business_address_suggestion_dismissals
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
