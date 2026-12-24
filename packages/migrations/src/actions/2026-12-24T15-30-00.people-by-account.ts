import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * People are known by their account (`user_accounts.id`), not by their Auth0 id, so someone who never
 * had an Auth0 login can be a super-admin and can ask for a workspace.
 *
 * - `super_admins.user_id` and `workspace_requests.user_id` point at the account. The Auth0 id stays
 *   next to it and is no longer required. Every row that exists gets its account, created here for
 *   someone who has none yet: an account needs no membership.
 * - `workspace_requests_one_open_per_account`: one open request per person, whichever way they signed
 *   in. The index on the Auth0 id stays for the server that runs while this one is being deployed.
 * - `invitations.email_sent_at`: when the invitation was emailed. NULL means it was not, and the link
 *   has to be passed on by hand.
 * - `audit_logs.user_id` names an account and no longer refers to the membership. Removing someone from
 *   a business cleared both the person and the business of every entry they had there.
 *
 * `super_admins` keeps its read-only policy: only a database administrator adds a super-admin.
 *
 * The migrator runs forward only. To roll back by hand, delete the rows with no `auth0_user_id`, then:
 * `ALTER TABLE accounter_schema.super_admins DROP COLUMN id, DROP COLUMN user_id;`
 * `ALTER TABLE accounter_schema.super_admins ADD PRIMARY KEY (auth0_user_id);`
 * `ALTER TABLE accounter_schema.workspace_requests DROP COLUMN user_id;`
 * `ALTER TABLE accounter_schema.workspace_requests ALTER COLUMN auth0_user_id SET NOT NULL;`
 * `ALTER TABLE accounter_schema.invitations DROP COLUMN email_sent_at;`
 * `ALTER TABLE accounter_schema.audit_logs ADD CONSTRAINT audit_logs_user_business_fkey
 *    FOREIGN KEY (user_id, business_id)
 *    REFERENCES accounter_schema.business_users (user_id, business_id)
 *    ON UPDATE CASCADE ON DELETE SET NULL NOT VALID;`
 */
export default {
  name: '2026-12-24T15-30-00.people-by-account.sql',
  run: ({ sql }) => sql`
    -- The policy of super_admins allows reading only, for the owner of the table too.
    ALTER TABLE accounter_schema.super_admins NO FORCE ROW LEVEL SECURITY;

    INSERT INTO accounter_schema.user_accounts (auth0_user_id)
    SELECT auth0_user_id FROM accounter_schema.super_admins
    UNION
    SELECT auth0_user_id FROM accounter_schema.workspace_requests
    ON CONFLICT (auth0_user_id) DO NOTHING;

    ALTER TABLE accounter_schema.super_admins DROP CONSTRAINT super_admins_pkey;
    ALTER TABLE accounter_schema.super_admins
      ALTER COLUMN auth0_user_id DROP NOT NULL,
      ADD COLUMN id UUID NOT NULL DEFAULT uuidv7() CONSTRAINT super_admins_pk PRIMARY KEY,
      ADD COLUMN user_id UUID
        CONSTRAINT super_admins_user_id_unique UNIQUE
        CONSTRAINT super_admins_user_id_fk
          REFERENCES accounter_schema.user_accounts (id) ON UPDATE CASCADE ON DELETE CASCADE,
      ADD CONSTRAINT super_admins_auth0_user_id_unique UNIQUE (auth0_user_id),
      ADD CONSTRAINT super_admins_person_check CHECK (user_id IS NOT NULL OR auth0_user_id IS NOT NULL);

    UPDATE accounter_schema.super_admins sa
    SET user_id = ua.id
    FROM accounter_schema.user_accounts ua
    WHERE ua.auth0_user_id = sa.auth0_user_id;

    ALTER TABLE accounter_schema.super_admins FORCE ROW LEVEL SECURITY;

    COMMENT ON COLUMN accounter_schema.super_admins.user_id IS
      'The account of the super-admin';

    ALTER TABLE accounter_schema.workspace_requests
      ALTER COLUMN auth0_user_id DROP NOT NULL,
      ADD COLUMN user_id UUID
        CONSTRAINT workspace_requests_user_id_fk
          REFERENCES accounter_schema.user_accounts (id) ON UPDATE CASCADE ON DELETE CASCADE;

    ALTER TABLE accounter_schema.workspace_requests DISABLE TRIGGER USER;
    UPDATE accounter_schema.workspace_requests wr
    SET user_id = ua.id
    FROM accounter_schema.user_accounts ua
    WHERE ua.auth0_user_id = wr.auth0_user_id;
    ALTER TABLE accounter_schema.workspace_requests ENABLE TRIGGER USER;

    ALTER TABLE accounter_schema.workspace_requests
      ADD CONSTRAINT workspace_requests_requester_check
        CHECK (user_id IS NOT NULL OR auth0_user_id IS NOT NULL);
    CREATE UNIQUE INDEX workspace_requests_one_open_per_account
      ON accounter_schema.workspace_requests (user_id)
      WHERE status = 'PENDING';
    CREATE INDEX workspace_requests_user_id_created_at_idx
      ON accounter_schema.workspace_requests (user_id, created_at DESC);

    COMMENT ON COLUMN accounter_schema.workspace_requests.user_id IS
      'The account of the person who sent the request';

    ALTER TABLE accounter_schema.invitations ADD COLUMN email_sent_at TIMESTAMPTZ;

    COMMENT ON COLUMN accounter_schema.invitations.email_sent_at IS
      'When the invitation was emailed; NULL when its link has to be passed on by hand';

    ALTER TABLE accounter_schema.audit_logs DROP CONSTRAINT audit_logs_user_business_fkey;

    COMMENT ON COLUMN accounter_schema.audit_logs.user_id IS
      'The account (user_accounts.id) of who did it. Not a foreign key: an entry outlives the membership and the account';
  `,
} satisfies MigrationExecutor;
