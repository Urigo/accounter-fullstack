import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The drafts and the final copies of the tax forms that are filled in from the books: form 1214
 * first, form 6111 next.
 *
 * - `tax_form_drafts`: the form as a person last saved it, one row per business, form and year.
 *   Saving again replaces the row. `cells` is an object by cell id, each with what the cell showed
 *   (`value`), what Accounter computed for it (`computed`) and whether a person had typed it
 *   (`typed`): a figure that comes out differently later is noticed by its `computed`. `file_date`
 *   and `file_hash` are of the file for the tax authority as it was then, when the form had one.
 * - `tax_form_finals`: the form a year was finalized with, once per business, form and year. It
 *   holds all of it: the form's data, the bytes of the file that was filed and of the filled-in
 *   official form, their SHA-256, and which blank form it was printed on.
 * - A final copy never changes. The trigger refuses an update or a delete for every role, which row
 *   level security does not do for a superuser. It does not cover TRUNCATE, which only the owner of
 *   the tables may run and the demo seed uses. The foreign key does not cascade, so a business that
 *   filed a form cannot be deleted either.
 * - `saved_by` and `finalized_by` are user ids with no foreign key, as in `report_1322_finals`: a
 *   user who leaves the business keeps what they saved.
 * - The typed values themselves stay in the tables of each form, such as `report_1214_profiles`.
 *
 * Row-level security is the tenant one of `2026-12-31T10-30-00.report-1323`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.tax_form_finals, accounter_schema.tax_form_drafts;`
 * `DROP FUNCTION IF EXISTS accounter_schema.refuse_tax_form_final_change();`
 */
export default {
  name: '2026-12-31T16-30-00.tax-form-drafts-and-finals.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.tax_form_drafts (
      owner_id  UUID        NOT NULL
                CONSTRAINT tax_form_drafts_owner_id_fk
                  REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      form      TEXT        NOT NULL
                CONSTRAINT tax_form_drafts_form_check CHECK (form IN ('1214', '6111')),
      year      INT         NOT NULL,
      cells     JSONB       NOT NULL
                CONSTRAINT tax_form_drafts_cells_check CHECK (jsonb_typeof(cells) = 'object'),
      file_date DATE,
      file_hash TEXT,
      saved_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      saved_by  UUID,
      CONSTRAINT tax_form_drafts_pk PRIMARY KEY (owner_id, form, year),
      CONSTRAINT tax_form_drafts_file_check CHECK ((file_date IS NULL) = (file_hash IS NULL))
    );

    COMMENT ON TABLE accounter_schema.tax_form_drafts IS
      'A tax form of a business and year as it was last saved; saving again replaces it';
    COMMENT ON COLUMN accounter_schema.tax_form_drafts.cells IS
      'Every cell as an object by cell id: the value shown, the computed value and whether a person typed it';
    COMMENT ON COLUMN accounter_schema.tax_form_drafts.file_date IS
      'The day the file for the tax authority states; null when the form had errors, so no file';
    COMMENT ON COLUMN accounter_schema.tax_form_drafts.file_hash IS
      'SHA-256 of the file for the tax authority, in hex; null when the form had no file';

    CREATE TABLE IF NOT EXISTS accounter_schema.tax_form_finals (
      id               UUID        NOT NULL DEFAULT uuidv7()
                       CONSTRAINT tax_form_finals_pk PRIMARY KEY,
      owner_id         UUID        NOT NULL
                       CONSTRAINT tax_form_finals_owner_id_fk
                         REFERENCES accounter_schema.businesses (id),
      form             TEXT        NOT NULL
                       CONSTRAINT tax_form_finals_form_check CHECK (form IN ('1214', '6111')),
      year             INT         NOT NULL,
      final_model      JSONB       NOT NULL,
      file_name        TEXT        NOT NULL,
      file_date        DATE        NOT NULL,
      file_content     BYTEA       NOT NULL,
      file_hash        TEXT        NOT NULL,
      form_name        TEXT        NOT NULL,
      form_content     BYTEA       NOT NULL,
      form_hash        TEXT        NOT NULL,
      form_pages       INT         NOT NULL,
      template_year    INT         NOT NULL,
      template_hash    TEXT        NOT NULL,
      signatories      JSONB       NOT NULL,
      finalized_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      finalized_by     UUID,
      finalize_reason  TEXT,
      CONSTRAINT tax_form_finals_owner_form_year_key UNIQUE (owner_id, form, year)
    );

    COMMENT ON TABLE accounter_schema.tax_form_finals IS
      'The final copy of a tax form of a business and year; it is written once and never changes';
    COMMENT ON COLUMN accounter_schema.tax_form_finals.final_model IS
      'The data of the form as it was finalized';
    COMMENT ON COLUMN accounter_schema.tax_form_finals.file_content IS
      'The file for the tax authority, byte for byte';
    COMMENT ON COLUMN accounter_schema.tax_form_finals.form_content IS
      'The official form filled in from that file, as a PDF';
    COMMENT ON COLUMN accounter_schema.tax_form_finals.template_hash IS
      'SHA-256 of the blank official form that was filled in, in hex';
    COMMENT ON COLUMN accounter_schema.tax_form_finals.signatories IS
      'Who was named on the form to sign it: an array of name and title';
    COMMENT ON COLUMN accounter_schema.tax_form_finals.finalize_reason IS
      'Why the form was finalized although the year had not ended';

    CREATE OR REPLACE FUNCTION accounter_schema.refuse_tax_form_final_change()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SET search_path = ''
    AS $$
    BEGIN
      RAISE EXCEPTION 'The final copy of a tax form cannot be changed or deleted (form %, year %)',
        OLD.form, OLD.year
        USING ERRCODE = 'restrict_violation';
    END;
    $$;

    DROP TRIGGER IF EXISTS refuse_tax_form_final_change ON accounter_schema.tax_form_finals;
    CREATE TRIGGER refuse_tax_form_final_change
      BEFORE UPDATE OR DELETE
      ON accounter_schema.tax_form_finals
      FOR EACH ROW
    EXECUTE FUNCTION accounter_schema.refuse_tax_form_final_change();

    ALTER TABLE accounter_schema.tax_form_drafts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.tax_form_drafts FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.tax_form_drafts;
    CREATE POLICY tenant_isolation ON accounter_schema.tax_form_drafts
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.tax_form_drafts;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.tax_form_drafts
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.tax_form_drafts;
    CREATE POLICY tenant_isolation_update ON accounter_schema.tax_form_drafts
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    ALTER TABLE accounter_schema.tax_form_finals ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.tax_form_finals FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.tax_form_finals;
    CREATE POLICY tenant_isolation ON accounter_schema.tax_form_finals
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.tax_form_finals;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.tax_form_finals
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.tax_form_finals;
    CREATE POLICY tenant_isolation_update ON accounter_schema.tax_form_finals
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
