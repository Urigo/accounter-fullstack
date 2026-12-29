import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Drops `business_users.auth0_user_id` and what existed only for it. A person's Auth0 id is on their
 * account (`user_accounts.auth0_user_id`) since `2026-12-24T14-00-00.user-accounts-merge-split-identities`.
 * The column stayed for the server from before that migration, which reads and writes it. That server
 * can no longer run on a database that has this migration.
 *
 * The trigger `business_users_ensure_account` also created the account of a membership inserted
 * without one. From here on whoever inserts a membership creates its account first, or
 * `business_users_user_account_fkey` refuses it.
 *
 * Refuses to run while a membership names its person only in the column. The trigger did not copy an
 * Auth0 id that another account already had. That happened when someone with an account accepted an
 * invitation on the server from before that migration, while it was being replaced: the membership is
 * then on the invitation's own account, which nobody can open. To repair it by hand, where the person
 * is not a member of that business already:
 * `UPDATE accounter_schema.business_users bu SET user_id = ua.id FROM accounter_schema.user_accounts ua
 *    WHERE ua.auth0_user_id = bu.auth0_user_id AND ua.id <> bu.user_id;`
 *
 * The migrator runs forward only. To roll back by hand, add the column and its index again and fill it:
 * `ALTER TABLE accounter_schema.business_users ADD COLUMN auth0_user_id TEXT;`
 * `UPDATE accounter_schema.business_users bu SET auth0_user_id = ua.auth0_user_id
 *    FROM accounter_schema.user_accounts ua WHERE ua.id = bu.user_id;`
 * `CREATE INDEX idx_business_users_auth0_user_id ON accounter_schema.business_users (auth0_user_id)
 *    WHERE auth0_user_id IS NOT NULL;`
 * then create the function and the trigger as section 6 of the migration named above does.
 */
export default {
  name: '2026-12-29T10-00-00.drop-business-users-auth0-user-id.sql',
  run: ({ sql }) => sql`
    DO $$
    DECLARE
      v_orphans INTEGER;
    BEGIN
      SELECT COUNT(*) INTO v_orphans
      FROM accounter_schema.business_users bu
      JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
      WHERE bu.auth0_user_id IS NOT NULL
        AND ua.is_placeholder;

      IF v_orphans > 0 THEN
        RAISE EXCEPTION
          '% membership(s) name their person only in business_users.auth0_user_id. '
          'Move them to the account with that Auth0 id before running this migration.', v_orphans;
      END IF;
    END $$;

    -- migration-conflict-allow: accounter_schema.business_users_ensure_account because the function is dropped for good, with the column it served
    -- The trigger goes first: it depends on both the function and the column.
    DROP TRIGGER IF EXISTS business_users_ensure_account ON accounter_schema.business_users;
    DROP FUNCTION IF EXISTS accounter_schema.business_users_ensure_account();

    DROP INDEX IF EXISTS accounter_schema.idx_business_users_auth0_user_id;
    ALTER TABLE accounter_schema.business_users DROP COLUMN IF EXISTS auth0_user_id;
  `,
} satisfies MigrationExecutor;
