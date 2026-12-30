import { sql } from 'slonik';
import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * `saved_report_views`: the named sets of filters a user keeps for a report.
 *
 * - A view belongs to one user in one business (`user_id`, `owner_id`). `user_id` has no foreign
 *   key, as in `discussions`: a user may leave the business.
 * - `report`: the report it is for, named as the GraphQL enum `SavedReportKind`.
 * - `settings`: what the report's address holds after the `?`. The client writes and reads it; the
 *   server keeps it as text.
 * - `saved_report_views_name_unique`: one view of a name per user, business and report, whatever
 *   its case. Saving under a name that is taken replaces that view.
 *
 * Row-level security is the tenant one every table has (`2026-12-20T10-02-00.rls-discussion-tables`);
 * the queries add the user.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE IF EXISTS accounter_schema.saved_report_views;`
 */
export default {
  name: '2026-12-24T10-00-00.saved-report-views.sql',
  run: async ({ connection }) => {
    await connection.query(sql.unsafe`
      CREATE TABLE IF NOT EXISTS accounter_schema.saved_report_views
      (
          id         uuid        DEFAULT uuidv7() NOT NULL
              CONSTRAINT saved_report_views_pk PRIMARY KEY,
          owner_id   uuid                         NOT NULL,
          user_id    uuid                         NOT NULL,
          report     text                         NOT NULL
              CONSTRAINT saved_report_views_report_check CHECK (report IN ('BALANCE')),
          name       text                         NOT NULL
              CONSTRAINT saved_report_views_name_check CHECK (char_length(name) BETWEEN 1 AND 60),
          settings   text                         NOT NULL
              CONSTRAINT saved_report_views_settings_check CHECK (char_length(settings) <= 20000),
          created_at timestamptz DEFAULT now()    NOT NULL,
          updated_at timestamptz DEFAULT now()    NOT NULL
      )
    `);
    await connection.query(sql.unsafe`
      CREATE UNIQUE INDEX IF NOT EXISTS saved_report_views_name_unique
        ON accounter_schema.saved_report_views (owner_id, user_id, report, lower(name))
    `);

    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.saved_report_views ENABLE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      ALTER TABLE accounter_schema.saved_report_views FORCE ROW LEVEL SECURITY
    `);
    await connection.query(sql.unsafe`
      DROP POLICY IF EXISTS tenant_isolation ON accounter_schema.saved_report_views
    `);
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation ON accounter_schema.saved_report_views
      FOR ALL
      USING (owner_id = ANY (accounter_schema.get_current_business_scope()))
      WITH CHECK (owner_id = accounter_schema.get_current_business_id())
    `);
    for (const command of ['delete', 'update'] as const) {
      await connection.query(
        sql.unsafe`DROP POLICY IF EXISTS ${sql.identifier([`tenant_isolation_${command}`])} ON accounter_schema.saved_report_views`,
      );
    }
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation_delete ON accounter_schema.saved_report_views
      AS RESTRICTIVE
      FOR DELETE
      USING (owner_id = accounter_schema.get_current_business_id())
    `);
    await connection.query(sql.unsafe`
      CREATE POLICY tenant_isolation_update ON accounter_schema.saved_report_views
      AS RESTRICTIVE
      FOR UPDATE
      USING (owner_id = accounter_schema.get_current_business_id())
    `);
  },
} satisfies MigrationExecutor;
