import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `document_issue_attempts`: every document handed to Green Invoice to be issued, written down
 * before it is handed over. Issuing bills and emails a client, and Green Invoice issues whatever it
 * is sent, also when it is sent twice. So this is what says that a document may have been issued
 * already, when the answer was lost, or the server stopped before the document was saved.
 *
 * - `sent_at` is null until the document is handed over, `external_id` until Green Invoice is known
 *   to have issued it, and `saved_at` until it is stored here. An attempt that came to nothing is
 *   deleted.
 * - Two attempts at the same document cannot both be unsaved, and neither can two attempts to bill a
 *   contract for the same period, whatever their text. The two partial unique indexes are what stops
 *   the second one, also when another server sends it.
 * - A saved attempt stays. It tells which document billed a contract for which period, whatever the
 *   text of the document says.
 *
 * Row-level security is the tenant one of `2026-12-31T14-30-00.charge-prior-period-adjustments`.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.document_issue_attempts;`
 */
export default {
  name: '2027-01-01T18-00-00.document-issue-attempts.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.document_issue_attempts (
      id             UUID        NOT NULL DEFAULT uuidv7()
                     CONSTRAINT document_issue_attempts_pk PRIMARY KEY,
      owner_id       UUID        NOT NULL
                     CONSTRAINT document_issue_attempts_owner_id_fk
                       REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      content_key    TEXT        NOT NULL,
      input          JSONB       NOT NULL,
      charge_id      UUID
                     CONSTRAINT document_issue_attempts_charge_id_fk
                       REFERENCES accounter_schema.charges (id) ON DELETE SET NULL,
      contract_id    UUID
                     CONSTRAINT document_issue_attempts_contract_id_fk
                       REFERENCES accounter_schema.clients_contracts (id) ON DELETE SET NULL,
      billing_period DATE,
      sent_at        TIMESTAMPTZ,
      external_id    TEXT
                     CONSTRAINT document_issue_attempts_external_id_uk UNIQUE,
      saved_at       TIMESTAMPTZ,
      created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT document_issue_attempts_saved_check
        CHECK (saved_at IS NULL OR external_id IS NOT NULL),
      CONSTRAINT document_issue_attempts_period_check
        CHECK (contract_id IS NULL OR billing_period IS NOT NULL)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS document_issue_attempts_unsaved_content_uk
      ON accounter_schema.document_issue_attempts (owner_id, content_key)
      WHERE saved_at IS NULL AND contract_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS document_issue_attempts_unsaved_bill_uk
      ON accounter_schema.document_issue_attempts (owner_id, contract_id, billing_period)
      WHERE saved_at IS NULL AND contract_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS document_issue_attempts_owner_id_idx
      ON accounter_schema.document_issue_attempts (owner_id);
    CREATE INDEX IF NOT EXISTS document_issue_attempts_charge_id_idx
      ON accounter_schema.document_issue_attempts (charge_id);
    CREATE INDEX IF NOT EXISTS document_issue_attempts_contract_id_idx
      ON accounter_schema.document_issue_attempts (contract_id);

    COMMENT ON TABLE accounter_schema.document_issue_attempts IS
      'Documents handed to Green Invoice to be issued, written before they are handed over, so none is issued twice';
    COMMENT ON COLUMN accounter_schema.document_issue_attempts.content_key IS
      'Hash of what makes two documents the same one: client, type, date, currency, amounts and texts';
    COMMENT ON COLUMN accounter_schema.document_issue_attempts.input IS
      'The document as it was asked for (DocumentIssueInput)';
    COMMENT ON COLUMN accounter_schema.document_issue_attempts.charge_id IS
      'The charge the document was issued for, when one was named';
    COMMENT ON COLUMN accounter_schema.document_issue_attempts.billing_period IS
      'What the document bills the contract for: the first day of the month, or the day a yearly term starts';
    COMMENT ON COLUMN accounter_schema.document_issue_attempts.sent_at IS
      'When the document was last handed to Green Invoice. Null: not yet, so it was not issued';
    COMMENT ON COLUMN accounter_schema.document_issue_attempts.external_id IS
      'The Green Invoice id of the document. Null: not known yet whether it was issued';
    COMMENT ON COLUMN accounter_schema.document_issue_attempts.saved_at IS
      'When the issued document was stored in documents. Null: not yet';

    DROP TRIGGER IF EXISTS update_document_issue_attempts_updated_at
      ON accounter_schema.document_issue_attempts;
    CREATE TRIGGER update_document_issue_attempts_updated_at
      BEFORE UPDATE
      ON accounter_schema.document_issue_attempts
      FOR EACH ROW
    EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.document_issue_attempts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.document_issue_attempts FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.document_issue_attempts;
    CREATE POLICY tenant_isolation ON accounter_schema.document_issue_attempts
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.document_issue_attempts;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.document_issue_attempts
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.document_issue_attempts;
    CREATE POLICY tenant_isolation_update ON accounter_schema.document_issue_attempts
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
