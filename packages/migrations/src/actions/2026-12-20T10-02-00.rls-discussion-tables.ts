import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Tenant isolation for `discussions` and `discussion_messages`, created after
 * `2026-05-12T09-00-00.enable-rls-all-tables.sql`. The policies are byte-identical to
 * `2026-09-28T10-30-00.rls-dynamic-report-comments.ts`; see there for the reasoning:
 *
 * - `tenant_isolation`: reads follow the request's business scope, writes are pinned to the single
 *   write-target business.
 * - The RESTRICTIVE `tenant_isolation_delete` and `tenant_isolation_update` stop a request from
 *   deleting or updating another in-scope business's rows. So a reply, resolve, edit or removal on
 *   a discussion of a business the request can read but not write updates no row.
 * - FORCE makes the policies apply to the table owner, which the application role inherits.
 *
 * The migrator runs forward only; dropping the tables (see `2026-12-20T10-01-00`) drops these.
 */
export default {
  name: '2026-12-20T10-02-00.rls-discussion-tables.sql',
  run: async ({ connection }) => {
    for (const table of ['discussions', 'discussion_messages'] as const) {
      await connection.query(
        sql.unsafe`ALTER TABLE accounter_schema.${sql.identifier([table])} ENABLE ROW LEVEL SECURITY`,
      );

      await connection.query(
        sql.unsafe`ALTER TABLE accounter_schema.${sql.identifier([table])} FORCE ROW LEVEL SECURITY`,
      );

      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.${sql.identifier([table])}`,
      );

      // Reads (USING): any business in the request's authorized scope.
      // Writes (WITH CHECK): strictly the single explicit write-target business.
      await connection.query(
        sql.unsafe`
          CREATE POLICY tenant_isolation ON accounter_schema.${sql.identifier([table])}
          FOR ALL
          USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
          WITH CHECK (owner_id = accounter_schema.get_current_business_id())
        `,
      );

      for (const command of ['delete', 'update'] as const) {
        await connection.query(
          sql.unsafe`DROP POLICY IF EXISTS ${sql.identifier([`tenant_isolation_${command}`])} ON accounter_schema.${sql.identifier([table])}`,
        );
      }

      await connection.query(
        sql.unsafe`
          CREATE POLICY tenant_isolation_delete ON accounter_schema.${sql.identifier([table])}
          AS RESTRICTIVE
          FOR DELETE
          USING (owner_id = accounter_schema.get_current_business_id())
        `,
      );

      await connection.query(
        sql.unsafe`
          CREATE POLICY tenant_isolation_update ON accounter_schema.${sql.identifier([table])}
          AS RESTRICTIVE
          FOR UPDATE
          USING (owner_id = accounter_schema.get_current_business_id())
        `,
      );
    }
  },
} satisfies MigrationExecutor;
