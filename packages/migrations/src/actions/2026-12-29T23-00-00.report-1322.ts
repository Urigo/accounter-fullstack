import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Forms 1322 and 1325 (נספח ג, נספח ג(1)): the capital gains of a company's traded securities,
 * per business and tax year.
 *
 * - `report_1322_profiles`: what a person chose for a year; everything else on the forms is
 *   computed. `withholding_rule` says which sales are reported as ones tax was withheld on,
 *   `foreign_asset_rule` which are of assets abroad, and `cell_overrides` holds the values typed
 *   over computed cells: an object by cell id, each entry with the typed text (`value`) and what
 *   Accounter had in the cell at that moment (`replaced`), so that a later change of that figure
 *   is noticed. The server validates the ids and values on every save
 *   (`report-1322-cells.helper.ts`).
 * - `report_1322_finals`: the forms as they were computed each time the year was finalized, with
 *   who finalized it, when and why. Rows are only added: the latest one of a year is its final
 *   copy, and the earlier ones are the copies it replaced.
 * - `finalized_by` is a user id with no foreign key, as in `tax_adjustment_document_finals`: a user
 *   who leaves the business keeps what they finalized.
 * - Both tables are new and empty, so their foreign keys have no rows to validate (FORCE
 *   row-level security hides them from the table's owner).
 *
 * Row-level security is the tenant one of `2026-12-28T20-00-00.tax-adjustment-documents`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.report_1322_finals;`
 * `DROP TABLE IF EXISTS accounter_schema.report_1322_profiles;`
 */
export default {
  name: '2026-12-29T23-00-00.report-1322.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.report_1322_profiles (
      owner_id           UUID        NOT NULL
                         CONSTRAINT report_1322_profiles_owner_id_fk
                           REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year               INT         NOT NULL,
      withholding_rule   TEXT        NOT NULL DEFAULT 'BY_SALE'
                         CONSTRAINT report_1322_profiles_withholding_rule_check
                           CHECK (withholding_rule IN ('BY_SALE', 'ALL_WITHHELD', 'NONE_WITHHELD')),
      foreign_asset_rule TEXT        NOT NULL DEFAULT 'BY_ISSUER'
                         CONSTRAINT report_1322_profiles_foreign_asset_rule_check
                           CHECK (foreign_asset_rule IN ('BY_ISSUER', 'NONE_FOREIGN')),
      cell_overrides     JSONB       NOT NULL DEFAULT '{}'::jsonb
                         CONSTRAINT report_1322_profiles_cell_overrides_check
                           CHECK (jsonb_typeof(cell_overrides) = 'object'),
      created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT report_1322_profiles_pk PRIMARY KEY (owner_id, year)
    );

    COMMENT ON TABLE accounter_schema.report_1322_profiles IS
      'What a person chose or typed for forms 1322 and 1325 of a business and year; the rest of the forms is computed';
    COMMENT ON COLUMN accounter_schema.report_1322_profiles.withholding_rule IS
      'Which sales go on the form of sales tax was withheld on: BY_SALE (those the bank withheld Israeli tax on), ALL_WITHHELD or NONE_WITHHELD';
    COMMENT ON COLUMN accounter_schema.report_1322_profiles.foreign_asset_rule IS
      'Which sales go on the form of assets abroad: BY_ISSUER (those of foreign issuers) or NONE_FOREIGN';
    COMMENT ON COLUMN accounter_schema.report_1322_profiles.cell_overrides IS
      'Values typed over computed cells, as an object by cell id: the typed text and the computed value it replaced; validated by the server on every save';

    DROP TRIGGER IF EXISTS update_report_1322_profiles_updated_at
      ON accounter_schema.report_1322_profiles;
    CREATE TRIGGER update_report_1322_profiles_updated_at
      BEFORE UPDATE
      ON accounter_schema.report_1322_profiles
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.report_1322_profiles ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.report_1322_profiles FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.report_1322_profiles;
    CREATE POLICY tenant_isolation ON accounter_schema.report_1322_profiles
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.report_1322_profiles;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.report_1322_profiles
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.report_1322_profiles;
    CREATE POLICY tenant_isolation_update ON accounter_schema.report_1322_profiles
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE TABLE IF NOT EXISTS accounter_schema.report_1322_finals (
      id              UUID        NOT NULL DEFAULT uuidv7()
                      CONSTRAINT report_1322_finals_pk PRIMARY KEY,
      owner_id        UUID        NOT NULL
                      CONSTRAINT report_1322_finals_owner_id_fk
                        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year            INT         NOT NULL,
      final_model     JSONB       NOT NULL,
      finalized_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      finalized_by    UUID,
      finalize_reason TEXT
    );

    CREATE INDEX IF NOT EXISTS report_1322_finals_owner_year_idx
      ON accounter_schema.report_1322_finals (owner_id, year, finalized_at DESC);

    COMMENT ON TABLE accounter_schema.report_1322_finals IS
      'Forms 1322 and 1325 of a business and year as they were computed each time the year was finalized; the latest row of a year is its final copy';
    COMMENT ON COLUMN accounter_schema.report_1322_finals.final_model IS
      'The forms as computed when they were finalized';
    COMMENT ON COLUMN accounter_schema.report_1322_finals.finalized_by IS
      'The user id of who finalized the forms';
    COMMENT ON COLUMN accounter_schema.report_1322_finals.finalize_reason IS
      'Why the forms were finalized although a check had failed or the year had not ended';

    ALTER TABLE accounter_schema.report_1322_finals ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.report_1322_finals FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.report_1322_finals;
    CREATE POLICY tenant_isolation ON accounter_schema.report_1322_finals
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.report_1322_finals;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.report_1322_finals
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.report_1322_finals;
    CREATE POLICY tenant_isolation_update ON accounter_schema.report_1322_finals
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
