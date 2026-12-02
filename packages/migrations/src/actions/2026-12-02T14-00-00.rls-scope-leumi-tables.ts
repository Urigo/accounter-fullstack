import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Multi-business read scope for the Bank Leumi raw tables.
 *
 * `2026-11-26T12-00-00.add-leumi-tables.sql` created them with a `tenant_isolation` policy that
 * reads through the single `get_current_business_id()`, the shape of the tables it was modelled
 * on, which `2026-11-14T12-00-00.rls-scope-otsar-hahayal-tables.sql` corrects for Otsar Hahayal.
 * This is the same fix for Leumi: reads follow the request's authorized scope, and RESTRICTIVE
 * per-command policies keep UPDATE and DELETE on the write target. See the Otsar Hahayal
 * migration and `2026-08-23T10-00-00.rls-scope-securities-tables.sql` for why widening `USING`
 * needs both.
 *
 * Scraper ingestion is unaffected. It only INSERTs, with `owner_id` set to the authenticated
 * business and `ON CONFLICT ... DO NOTHING` on keys that start with `owner_id`.
 */
export default {
  name: '2026-12-02T14-00-00.rls-scope-leumi-tables.sql',
  run: async ({ connection }) => {
    const tables = [
      'leumi_ils_account_transactions',
      'leumi_foreign_account_transactions',
      'leumi_creditcard_transactions',
    ];

    for (const table of tables) {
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

      // DELETE is authorized by USING alone.
      await connection.query(
        sql.unsafe`
          CREATE POLICY tenant_isolation_delete ON accounter_schema.${sql.identifier([table])}
          AS RESTRICTIVE
          FOR DELETE
          USING (owner_id = accounter_schema.get_current_business_id())
        `,
      );

      // UPDATE consults USING to pick the row; without this a row owned by another business in
      // the read scope could be updated into the write target's ownership.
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
