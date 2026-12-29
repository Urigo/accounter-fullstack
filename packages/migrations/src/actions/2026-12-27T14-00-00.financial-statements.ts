import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `financial_statements`: the annual financial statements (דוחות כספיים) of a business and year
 * (`docs/financial-statements/spec.md`).
 *
 * - `settings`: what the dynamic report templates do not say: the rows of each statement and the
 *   template nodes they sum, the notes and their texts, who signs. The server validates it on
 *   every save (`settings.helper.ts` of the `financial-statements` module); the database keeps it
 *   as it is.
 * - `final_model`, `finalized_at`, `finalized_by`, `finalize_reason`: the document as it was
 *   computed when the year was finalized, who finalized it and, when a check had failed, why it
 *   was finalized anyway. All NULL until then. Saving the settings never touches them.
 * - `finalized_by` is a user id with no foreign key, as `finalized_by` of the payroll runs and
 *   `started_by` of the discussions: a user who leaves the business keeps what they finalized.
 * - The foreign key to `businesses` is declared with the table, which is new and empty, so there
 *   are no rows to validate (FORCE row-level security hides them from the table's owner).
 *
 * Row-level security is the tenant one of `2026-12-22T12-00-00.shaam-6111-settings`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.financial_statements;`
 */
export default {
  name: '2026-12-27T14-00-00.financial-statements.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.financial_statements (
      owner_id        UUID        NOT NULL
                      CONSTRAINT financial_statements_owner_id_fk
                        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year            INT         NOT NULL,
      settings        JSONB       NOT NULL,
      final_model     JSONB,
      finalized_at    TIMESTAMPTZ,
      finalized_by    UUID,
      finalize_reason TEXT,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT financial_statements_pk PRIMARY KEY (owner_id, year)
    );

    COMMENT ON TABLE accounter_schema.financial_statements IS
      'The annual financial statements of a business and year: their settings and, once finalized, the document as it was computed';
    COMMENT ON COLUMN accounter_schema.financial_statements.settings IS
      'The statements settings (rows, links to dynamic report template nodes, notes, signatories), validated by the server on every save';
    COMMENT ON COLUMN accounter_schema.financial_statements.final_model IS
      'The document as computed when the year was finalized; NULL while it is a draft';
    COMMENT ON COLUMN accounter_schema.financial_statements.finalized_by IS
      'The user id of who finalized the statements';
    COMMENT ON COLUMN accounter_schema.financial_statements.finalize_reason IS
      'Why the statements were finalized although a check had failed';

    DROP TRIGGER IF EXISTS update_financial_statements_updated_at
      ON accounter_schema.financial_statements;
    CREATE TRIGGER update_financial_statements_updated_at
      BEFORE UPDATE
      ON accounter_schema.financial_statements
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.financial_statements ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.financial_statements FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.financial_statements;
    CREATE POLICY tenant_isolation ON accounter_schema.financial_statements
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.financial_statements;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.financial_statements
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.financial_statements;
    CREATE POLICY tenant_isolation_update ON accounter_schema.financial_statements
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
