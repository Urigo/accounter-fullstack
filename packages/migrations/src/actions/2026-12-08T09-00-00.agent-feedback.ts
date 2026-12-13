import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Feedback AI agents send about the API (`submitAgentFeedback`): what was missing, confusing,
 * broken or slow while they worked on a user's behalf.
 *
 * - `owner_id` is the business the caller was acting for (the request's write target). Rows go
 *   with their business: `ON DELETE CASCADE`.
 * - `user_id` is the acting user, with no FK, like `dynamic_report_comments.author_id`: a user who
 *   leaves the business keeps their feedback. NULL for a caller with no user row (an API key).
 * - `client` is the request's `X-Agent-Client` header: the agent client that carried the call
 *   (the MCP server, for instance). `agent_name` is what the agent says about itself.
 * - `kind` and `status` mirror the GraphQL enums `AgentFeedbackKind` and `AgentFeedbackStatus`.
 *   They are text with a CHECK rather than Postgres enums, so adding a value is one constraint
 *   swap and never an `ALTER TYPE` outside a transaction.
 * - The length CHECKs repeat the limits the server validates (`agent-feedback.helper.ts`), so a
 *   row written by any other path is held to them too.
 * - `id` defaults to `uuidv7()`, as every id in the schema does since
 *   `2026-09-09T10-00-00.uuidv7-id-defaults` (`uuidv7-id-defaults.test.ts` rejects a new
 *   `gen_random_uuid()` default).
 *
 * The index serves both readers: the list (a business's feedback, newest first) and the
 * anti-spam count (a caller's rows of the last 24 hours).
 *
 * RLS is the standard tenant shape (see `2026-12-03T12-00-00.add-payoneer-transactions`): reads
 * follow the request's business scope, writes are pinned to the write target, and the RESTRICTIVE
 * per-command policies keep UPDATE and DELETE on the write target too.
 *
 * Reverting: the migrator is forward-only (`MigrationExecutor` has no `down` hook), so the inverse
 * is written here. The table is new and nothing references it:
 * `DROP TABLE IF EXISTS accounter_schema.agent_feedback;` removes it with its index, trigger and
 * policies.
 */
export default {
  name: '2026-12-08T09-00-00.agent-feedback.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.agent_feedback (
      id         UUID        NOT NULL DEFAULT uuidv7()
                             CONSTRAINT agent_feedback_pk PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      owner_id   UUID        NOT NULL
                             CONSTRAINT agent_feedback_owner_id_fk
                               REFERENCES accounter_schema.businesses (id) ON DELETE CASCADE,
      user_id    UUID,
      kind       TEXT        NOT NULL
                             CONSTRAINT agent_feedback_kind_check CHECK (
                               kind IN (
                                 'BUG', 'MISSING_CAPABILITY', 'CONFUSING', 'INEFFICIENT', 'IDEA', 'PRAISE'
                               )
                             ),
      summary    TEXT        NOT NULL
                             CONSTRAINT agent_feedback_summary_length
                               CHECK (char_length(summary) BETWEEN 1 AND 500),
      details    TEXT
                             CONSTRAINT agent_feedback_details_length
                               CHECK (char_length(details) <= 8000),
      subject    TEXT
                             CONSTRAINT agent_feedback_subject_length
                               CHECK (char_length(subject) <= 200),
      agent_name TEXT
                             CONSTRAINT agent_feedback_agent_name_length
                               CHECK (char_length(agent_name) <= 100),
      client     TEXT
                             CONSTRAINT agent_feedback_client_length
                               CHECK (char_length(client) <= 120),
      status     TEXT        NOT NULL DEFAULT 'NEW'
                             CONSTRAINT agent_feedback_status_check CHECK (
                               status IN ('NEW', 'ACKNOWLEDGED', 'DONE', 'DISMISSED')
                             )
    );

    COMMENT ON TABLE accounter_schema.agent_feedback IS
      'Feedback AI agents send about the API through submitAgentFeedback';
    COMMENT ON COLUMN accounter_schema.agent_feedback.owner_id IS
      'The business the caller was acting for';
    COMMENT ON COLUMN accounter_schema.agent_feedback.user_id IS
      'The acting user. NULL for a caller with no user row, such as an API key';
    COMMENT ON COLUMN accounter_schema.agent_feedback.subject IS
      'What the feedback is about: a schema coordinate, an operation name or a tool name';
    COMMENT ON COLUMN accounter_schema.agent_feedback.agent_name IS
      'The model or client name the agent reported for itself';
    COMMENT ON COLUMN accounter_schema.agent_feedback.client IS
      'The X-Agent-Client header of the request that sent the feedback';

    CREATE INDEX IF NOT EXISTS agent_feedback_owner_id_created_at_idx
      ON accounter_schema.agent_feedback (owner_id, created_at DESC);

    DROP TRIGGER IF EXISTS update_agent_feedback_updated_at ON accounter_schema.agent_feedback;
    CREATE TRIGGER update_agent_feedback_updated_at
      BEFORE UPDATE ON accounter_schema.agent_feedback
      FOR EACH ROW
      EXECUTE PROCEDURE accounter_schema.update_general_updated_at();

    ALTER TABLE accounter_schema.agent_feedback ENABLE ROW LEVEL SECURITY;
    ALTER TABLE accounter_schema.agent_feedback FORCE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.agent_feedback;
    CREATE POLICY tenant_isolation ON accounter_schema.agent_feedback
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_delete ON accounter_schema.agent_feedback;
    CREATE POLICY tenant_isolation_delete ON accounter_schema.agent_feedback
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id());

    DROP POLICY IF EXISTS tenant_isolation_update ON accounter_schema.agent_feedback;
    CREATE POLICY tenant_isolation_update ON accounter_schema.agent_feedback
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id());
  `,
} satisfies MigrationExecutor;
