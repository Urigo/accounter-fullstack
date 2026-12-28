import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `financial_statements_replaced_finals`: the finalized copies of a year's financial statements
 * that a later finalizing replaced (`docs/financial-statements/spec.md`, "Finalizing").
 *
 * `financial_statements.final_model` holds one copy, the current one. Finalizing a year again used
 * to overwrite it, and the document that had been signed, and that the next year's comparatives had
 * been printed from, was gone. The copy that is replaced is now moved here first, in the same
 * transaction, with who finalized it, when and why, and who replaced it and when.
 *
 * - One row per replacement: a year finalized three times has two rows.
 * - `finalized_by` and `replaced_by` are user ids with no foreign key, as `finalized_by` of
 *   `financial_statements`: a user who leaves the business keeps what they finalized.
 * - The table is new and empty, so its foreign key has no rows to validate (FORCE row-level
 *   security hides them from the table's owner).
 *
 * Row-level security is the tenant one of `2026-12-27T14-00-00.financial-statements`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.financial_statements_replaced_finals;`
 */
export default {
  name: '2026-12-27T18-00-00.financial-statements-replaced-finals.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.financial_statements_replaced_finals (
      id              UUID        NOT NULL DEFAULT uuidv7()
                      CONSTRAINT financial_statements_replaced_finals_pk PRIMARY KEY,
      owner_id        UUID        NOT NULL
                      CONSTRAINT financial_statements_replaced_finals_owner_id_fk
                        REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      year            INT         NOT NULL,
      final_model     JSONB       NOT NULL,
      finalized_at    TIMESTAMPTZ,
      finalized_by    UUID,
      finalize_reason TEXT,
      replaced_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      replaced_by     UUID
    );

    CREATE INDEX IF NOT EXISTS financial_statements_replaced_finals_owner_year_idx
      ON accounter_schema.financial_statements_replaced_finals (owner_id, year, replaced_at DESC);

    COMMENT ON TABLE accounter_schema.financial_statements_replaced_finals IS
      'The finalized copies of a year''s financial statements that a later finalizing replaced';
    COMMENT ON COLUMN accounter_schema.financial_statements_replaced_finals.final_model IS
      'The document as it was stored in financial_statements.final_model until it was replaced';
    COMMENT ON COLUMN accounter_schema.financial_statements_replaced_finals.finalized_at IS
      'When the replaced copy had been finalized';
    COMMENT ON COLUMN accounter_schema.financial_statements_replaced_finals.finalized_by IS
      'The user id of who had finalized the replaced copy';
    COMMENT ON COLUMN accounter_schema.financial_statements_replaced_finals.finalize_reason IS
      'The reason the replaced copy had been finalized with, when it had one';
    COMMENT ON COLUMN accounter_schema.financial_statements_replaced_finals.replaced_by IS
      'The user id of who finalized the year again';

    ALTER TABLE accounter_schema.financial_statements_replaced_finals ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.financial_statements_replaced_finals FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation
      ON accounter_schema.financial_statements_replaced_finals;
    CREATE POLICY tenant_isolation ON accounter_schema.financial_statements_replaced_finals
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete
      ON accounter_schema.financial_statements_replaced_finals;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.financial_statements_replaced_finals
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update
      ON accounter_schema.financial_statements_replaced_finals;
    CREATE POLICY tenant_isolation_update ON accounter_schema.financial_statements_replaced_finals
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
