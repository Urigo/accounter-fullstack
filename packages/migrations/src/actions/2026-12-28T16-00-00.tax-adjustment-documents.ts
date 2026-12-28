import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * The tax adjustment report (דוח התאמה למס) as a document a person signs: the accountant's
 * covering letter and the adjustment table of a business and year.
 *
 * - `tax_adjustment_documents.settings`: what the tax report does not say: the letter's text, who
 *   signs it and when, whether a person reviewed the text this year, the captions of the table and
 *   who signs under it. The server validates it on every save (`settings.helper.ts` of the
 *   `tax-adjustment-document` module); the database keeps it as it is.
 * - `tax_adjustment_document_finals`: the document as it was computed each time the year was
 *   finalized, with who finalized it, when and why. Rows are only added: the latest one of a year
 *   is its final copy, and the earlier ones are the copies it replaced.
 * - `finalized_by` is a user id with no foreign key, as `finalized_by` of `financial_statements`:
 *   a user who leaves the business keeps what they finalized.
 * - Both tables are new and empty, so their foreign keys have no rows to validate (FORCE
 *   row-level security hides them from the table's owner).
 *
 * Row-level security is the tenant one of `2026-12-27T14-00-00.financial-statements`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.tax_adjustment_document_finals;`
 * `DROP TABLE IF EXISTS accounter_schema.tax_adjustment_documents;`
 */
export default {
  name: '2026-12-28T16-00-00.tax-adjustment-documents.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.tax_adjustment_documents (
      owner_id   UUID        NOT NULL
                 CONSTRAINT tax_adjustment_documents_owner_id_fk
                   REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year       INT         NOT NULL,
      settings   JSONB       NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT tax_adjustment_documents_pk PRIMARY KEY (owner_id, year)
    );

    COMMENT ON TABLE accounter_schema.tax_adjustment_documents IS
      'The settings of the printed tax adjustment report of a business and year: the covering letter, the captions and who signs';
    COMMENT ON COLUMN accounter_schema.tax_adjustment_documents.settings IS
      'The document settings (letter text, signer, reviewed mark, captions, signatories), validated by the server on every save';

    DROP TRIGGER IF EXISTS update_tax_adjustment_documents_updated_at
      ON accounter_schema.tax_adjustment_documents;
    CREATE TRIGGER update_tax_adjustment_documents_updated_at
      BEFORE UPDATE
      ON accounter_schema.tax_adjustment_documents
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.tax_adjustment_documents ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.tax_adjustment_documents FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.tax_adjustment_documents;
    CREATE POLICY tenant_isolation ON accounter_schema.tax_adjustment_documents
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.tax_adjustment_documents;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.tax_adjustment_documents
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.tax_adjustment_documents;
    CREATE POLICY tenant_isolation_update ON accounter_schema.tax_adjustment_documents
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());

    CREATE TABLE IF NOT EXISTS accounter_schema.tax_adjustment_document_finals (
      id              UUID        NOT NULL DEFAULT uuidv7()
                      CONSTRAINT tax_adjustment_document_finals_pk PRIMARY KEY,
      owner_id        UUID        NOT NULL
                      CONSTRAINT tax_adjustment_document_finals_owner_id_fk
                        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year            INT         NOT NULL,
      final_model     JSONB       NOT NULL,
      finalized_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      finalized_by    UUID,
      finalize_reason TEXT
    );

    CREATE INDEX IF NOT EXISTS tax_adjustment_document_finals_owner_year_idx
      ON accounter_schema.tax_adjustment_document_finals (owner_id, year, finalized_at DESC);

    COMMENT ON TABLE accounter_schema.tax_adjustment_document_finals IS
      'The printed tax adjustment report of a business and year as it was computed each time the year was finalized; the latest row of a year is its final copy';
    COMMENT ON COLUMN accounter_schema.tax_adjustment_document_finals.final_model IS
      'The document as computed when it was finalized';
    COMMENT ON COLUMN accounter_schema.tax_adjustment_document_finals.finalized_by IS
      'The user id of who finalized the document';
    COMMENT ON COLUMN accounter_schema.tax_adjustment_document_finals.finalize_reason IS
      'Why the document was finalized although a check had failed or the year had not ended';

    ALTER TABLE accounter_schema.tax_adjustment_document_finals ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.tax_adjustment_document_finals FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.tax_adjustment_document_finals;
    CREATE POLICY tenant_isolation ON accounter_schema.tax_adjustment_document_finals
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete
      ON accounter_schema.tax_adjustment_document_finals;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.tax_adjustment_document_finals
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update
      ON accounter_schema.tax_adjustment_document_finals;
    CREATE POLICY tenant_isolation_update ON accounter_schema.tax_adjustment_document_finals
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
