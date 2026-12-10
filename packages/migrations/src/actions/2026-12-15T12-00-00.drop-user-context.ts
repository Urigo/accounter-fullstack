import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Drops `user_context` (#5229, step 3 of 3).
 *
 * `2026-12-14T12-00-00.admin-context-on-businesses-admin` copied every admin context onto its
 * admin business's `businesses_admin` row, and since then nothing reads or writes `user_context`.
 * Its row level security policies, indexes and foreign keys go with it.
 *
 * Before dropping, it checks that every `user_context` row has its admin context on
 * `businesses_admin`, and fails otherwise, so a context that was never copied is not lost.
 *
 * The drop is not CASCADE: if a function or view still reads the table, the migration fails
 * instead of dropping that too.
 *
 * The migrator runs forward only. A rollback recreates the table from `businesses_admin` (the
 * deprecated `foreign_securities_*` columns were not carried over and come back empty):
 * ```sql
 * CREATE TABLE accounter_schema.user_context AS
 *   SELECT ba.id AS owner_id, ba.default_local_currency, ... -- every admin context column
 *   FROM accounter_schema.businesses_admin ba
 *   WHERE ba.default_tax_category_id IS NOT NULL;
 * ALTER TABLE accounter_schema.user_context ADD CONSTRAINT user_context_pk PRIMARY KEY (owner_id);
 * -- then its foreign keys, and the RLS policies of 2026-05-25T10-00-00.rls-multi-business-scope
 * -- and 2026-05-26T10-00-00.rls-delete-write-target
 * ```
 */
export default {
  name: '2026-12-15T12-00-00.drop-user-context.sql',
  run: async ({ connection }) => {
    // The check runs with no tenant session, so FORCE RLS would hide every row from it.
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin NO FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.user_context NO FORCE ROW LEVEL SECURITY
    `);

    const uncopied = (await connection.anyFirst(sql.unsafe`
      SELECT uc.owner_id
      FROM accounter_schema.user_context uc
      LEFT JOIN accounter_schema.businesses_admin ba ON ba.id = uc.owner_id
      WHERE ba.default_tax_category_id IS NULL
    `)) as ReadonlyArray<string>;
    if (uncopied.length > 0) {
      throw new Error(
        `Not dropping user_context: the admin context of ${uncopied.join(', ')} is not on businesses_admin.`,
      );
    }

    await connection.query(sql.unsafe`DROP TABLE accounter_schema.user_context`);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.businesses_admin FORCE ROW LEVEL SECURITY
    `);
  },
} satisfies MigrationExecutor;
