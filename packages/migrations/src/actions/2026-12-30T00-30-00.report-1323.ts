import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Form 1323 (נספח ד): a company's income from abroad and the foreign tax it paid on it, per business
 * and tax year.
 *
 * - `report_1323_profiles`: the values a person typed for a year; everything else on the form is
 *   computed. `cell_overrides` is an object by cell id, each entry with the typed text (`value`)
 *   and what Accounter had in the cell at that moment (`replaced`), so that a later change of that
 *   figure is noticed. The server validates the ids and values on every save
 *   (`form-1323-cells.helper.ts`).
 * - `report_1323_finals`: the form as it was computed each time the year was finalized, with who
 *   finalized it, when and why. Rows are only added: the latest one of a year is its final copy,
 *   and the earlier ones are the copies it replaced.
 * - `finalized_by` is a user id with no foreign key, as in `report_1322_finals`: a user who leaves
 *   the business keeps what they finalized.
 * - Both tables are new and empty, so their foreign keys have no rows to validate (FORCE
 *   row-level security hides them from the table's owner).
 *
 * Row-level security is the tenant one of `2026-12-29T23-00-00.report-1322`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.report_1323_finals;`
 * `DROP TABLE IF EXISTS accounter_schema.report_1323_profiles;`
 */
export default {
  name: '2026-12-30T00-30-00.report-1323.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.report_1323_profiles (
      owner_id       UUID        NOT NULL
                     CONSTRAINT report_1323_profiles_owner_id_fk
                       REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year           INT         NOT NULL,
      cell_overrides JSONB       NOT NULL DEFAULT '{}'::jsonb
                     CONSTRAINT report_1323_profiles_cell_overrides_check
                       CHECK (jsonb_typeof(cell_overrides) = 'object'),
      created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT report_1323_profiles_pk PRIMARY KEY (owner_id, year)
    );

    COMMENT ON TABLE accounter_schema.report_1323_profiles IS
      'What a person typed for form 1323 of a business and year; the rest of the form is computed';
    COMMENT ON COLUMN accounter_schema.report_1323_profiles.cell_overrides IS
      'Values typed over computed cells, as an object by cell id: the typed text and the computed value it replaced; validated by the server on every save';

    DROP TRIGGER IF EXISTS update_report_1323_profiles_updated_at
      ON accounter_schema.report_1323_profiles;
    CREATE TRIGGER update_report_1323_profiles_updated_at
      BEFORE UPDATE
      ON accounter_schema.report_1323_profiles
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.report_1323_profiles ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.report_1323_profiles FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.report_1323_profiles;
    CREATE POLICY tenant_isolation ON accounter_schema.report_1323_profiles
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.report_1323_profiles;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.report_1323_profiles
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.report_1323_profiles;
    CREATE POLICY tenant_isolation_update ON accounter_schema.report_1323_profiles
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE TABLE IF NOT EXISTS accounter_schema.report_1323_finals (
      id              UUID        NOT NULL DEFAULT uuidv7()
                      CONSTRAINT report_1323_finals_pk PRIMARY KEY,
      owner_id        UUID        NOT NULL
                      CONSTRAINT report_1323_finals_owner_id_fk
                        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year            INT         NOT NULL,
      final_model     JSONB       NOT NULL,
      finalized_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      finalized_by    UUID,
      finalize_reason TEXT
    );

    CREATE INDEX IF NOT EXISTS report_1323_finals_owner_year_idx
      ON accounter_schema.report_1323_finals (owner_id, year, finalized_at DESC);

    COMMENT ON TABLE accounter_schema.report_1323_finals IS
      'Form 1323 of a business and year as it was computed each time the year was finalized; the latest row of a year is its final copy';
    COMMENT ON COLUMN accounter_schema.report_1323_finals.final_model IS
      'The form as computed when it was finalized';
    COMMENT ON COLUMN accounter_schema.report_1323_finals.finalized_by IS
      'The user id of who finalized the form';
    COMMENT ON COLUMN accounter_schema.report_1323_finals.finalize_reason IS
      'Why the form was finalized although a check had failed or the year had not ended';

    ALTER TABLE accounter_schema.report_1323_finals ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.report_1323_finals FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.report_1323_finals;
    CREATE POLICY tenant_isolation ON accounter_schema.report_1323_finals
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.report_1323_finals;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.report_1323_finals
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.report_1323_finals;
    CREATE POLICY tenant_isolation_update ON accounter_schema.report_1323_finals
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
