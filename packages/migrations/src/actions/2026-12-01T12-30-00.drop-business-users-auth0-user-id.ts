import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Drops `business_users.auth0_user_id`. A user's Auth0 id lives on their account
 * (`user_accounts.auth0_user_id`, unique), which every membership references since
 * `2026-12-01T12-00-00.user-accounts-merge-split-identities`. The server stopped reading the column
 * in the same release and stops writing it with this one.
 *
 * The migrator runs forward only. To roll back by hand:
 * `ALTER TABLE accounter_schema.business_users ADD COLUMN auth0_user_id TEXT;`
 * `UPDATE accounter_schema.business_users bu SET auth0_user_id = ua.auth0_user_id
 *  FROM accounter_schema.user_accounts ua WHERE ua.id = bu.user_id;`
 * `CREATE INDEX idx_business_users_auth0_user_id ON accounter_schema.business_users(auth0_user_id)
 *  WHERE auth0_user_id IS NOT NULL;`
 */
export default {
  name: '2026-12-01T12-30-00.drop-business-users-auth0-user-id.sql',
  run: ({ sql }) => sql`
    DROP INDEX IF EXISTS accounter_schema.idx_business_users_auth0_user_id;
    ALTER TABLE accounter_schema.business_users DROP COLUMN IF EXISTS auth0_user_id;
  `,
} satisfies MigrationExecutor;
