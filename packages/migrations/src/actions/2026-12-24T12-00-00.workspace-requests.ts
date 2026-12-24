import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `workspace_requests`: a signed-in person with no business asks for a workspace for their
 * company (`requestWorkspace`), and a super-admin approves or declines it.
 *
 * - A request has no tenant: the person who sends it belongs to no business yet. So the table has
 *   no `owner_id` and no row-level security, like `invitations`. The server reads and writes it
 *   only through two providers: one limited to the caller's own rows, one for super-admins.
 * - `auth0_user_id` and `email` are the requester's, taken from their verified sign-in and never
 *   from what they typed. `email` is stored in lower case: an approval invites that address.
 * - `workspace_requests_one_open_per_user`: one open request per login. Sending again while one is
 *   open replaces its details (the upsert of `requestWorkspace` names this index).
 * - `status` mirrors the GraphQL enum `WorkspaceRequestStatus`. It is text with a CHECK rather
 *   than a Postgres enum, so adding a value is one constraint swap.
 * - `workspace_requests_decision_check` keeps the columns of a decision in step with the status:
 *   an open request has none, a declined one has no business, an approved one has no reason.
 * - `business_id` is the tenant an approval created. `ON DELETE SET NULL`: deleting a tenant keeps
 *   the record that it was asked for. The foreign key is declared with the table, which is new and
 *   empty, so there are no rows to validate against `businesses_admin` (FORCE row-level security
 *   hides its rows from a validation the table owner runs).
 * - `decided_by_user_id` is the super-admin's user id, with no foreign key, as in `agent_feedback`:
 *   a user who leaves keeps their decisions.
 * - The length CHECKs repeat the limits the server validates (`workspace-request.helper.ts`).
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.workspace_requests;`
 */
export default {
  name: '2026-12-24T12-00-00.workspace-requests.sql',
  run: ({ sql }) => sql`
    CREATE TABLE IF NOT EXISTS accounter_schema.workspace_requests (
      id                 UUID        NOT NULL DEFAULT uuidv7()
                                     CONSTRAINT workspace_requests_pk PRIMARY KEY,
      created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
      auth0_user_id      TEXT        NOT NULL
                                     CONSTRAINT workspace_requests_auth0_user_id_length
                                       CHECK (char_length(auth0_user_id) BETWEEN 1 AND 255),
      email              TEXT        NOT NULL
                                     CONSTRAINT workspace_requests_email_check
                                       CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 320),
      company_name       TEXT        NOT NULL
                                     CONSTRAINT workspace_requests_company_name_length
                                       CHECK (char_length(company_name) BETWEEN 1 AND 200),
      company_number     TEXT        NOT NULL
                                     CONSTRAINT workspace_requests_company_number_length
                                       CHECK (char_length(company_number) BETWEEN 1 AND 40),
      banks              TEXT        NOT NULL
                                     CONSTRAINT workspace_requests_banks_length
                                       CHECK (char_length(banks) BETWEEN 1 AND 1000),
      accountant         TEXT
                                     CONSTRAINT workspace_requests_accountant_length
                                       CHECK (char_length(accountant) BETWEEN 1 AND 300),
      note               TEXT
                                     CONSTRAINT workspace_requests_note_length
                                       CHECK (char_length(note) BETWEEN 1 AND 2000),
      status             TEXT        NOT NULL DEFAULT 'PENDING'
                                     CONSTRAINT workspace_requests_status_check
                                       CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED')),
      decline_reason     TEXT
                                     CONSTRAINT workspace_requests_decline_reason_length
                                       CHECK (char_length(decline_reason) BETWEEN 1 AND 1000),
      decided_at         TIMESTAMPTZ,
      decided_by_user_id UUID,
      business_id        UUID
                                     CONSTRAINT workspace_requests_business_id_fk
                                       REFERENCES accounter_schema.businesses_admin (id) ON DELETE SET NULL,
      CONSTRAINT workspace_requests_decision_check CHECK (
        (status = 'PENDING' AND decided_at IS NULL AND business_id IS NULL AND decline_reason IS NULL)
        OR (status = 'APPROVED' AND decided_at IS NOT NULL AND decline_reason IS NULL)
        OR (status = 'DECLINED' AND decided_at IS NOT NULL AND business_id IS NULL)
      )
    );

    COMMENT ON TABLE accounter_schema.workspace_requests IS
      'Requests for a workspace, sent by signed-in people who belong to no business, for a super-admin to approve or decline';
    COMMENT ON COLUMN accounter_schema.workspace_requests.auth0_user_id IS
      'The login that sent the request, from its verified token';
    COMMENT ON COLUMN accounter_schema.workspace_requests.email IS
      'The verified email of that login, in lower case. An approval invites this address';
    COMMENT ON COLUMN accounter_schema.workspace_requests.banks IS
      'The banks and cards the company uses, as the requester wrote them';
    COMMENT ON COLUMN accounter_schema.workspace_requests.decline_reason IS
      'Why the request was declined, shown to the requester';
    COMMENT ON COLUMN accounter_schema.workspace_requests.decided_by_user_id IS
      'The user id of the super-admin who approved or declined';
    COMMENT ON COLUMN accounter_schema.workspace_requests.business_id IS
      'The tenant created when the request was approved';

    CREATE UNIQUE INDEX IF NOT EXISTS workspace_requests_one_open_per_user
      ON accounter_schema.workspace_requests (auth0_user_id)
      WHERE status = 'PENDING';

    CREATE INDEX IF NOT EXISTS workspace_requests_auth0_user_id_created_at_idx
      ON accounter_schema.workspace_requests (auth0_user_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS workspace_requests_business_id_idx
      ON accounter_schema.workspace_requests (business_id)
      WHERE business_id IS NOT NULL;

    DROP TRIGGER IF EXISTS update_workspace_requests_updated_at ON accounter_schema.workspace_requests;
    CREATE TRIGGER update_workspace_requests_updated_at
      BEFORE UPDATE ON accounter_schema.workspace_requests
      FOR EACH ROW
      EXECUTE PROCEDURE accounter_schema.update_general_updated_at();
  `,
} satisfies MigrationExecutor;
