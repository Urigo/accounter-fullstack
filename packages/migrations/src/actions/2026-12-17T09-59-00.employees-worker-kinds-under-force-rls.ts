import { type MigrationExecutor } from '../pg-migrator.js';
import employeesWorkerKinds from './2026-12-17T10-00-00.employees-worker-kinds.js';

/**
 * Runs `2026-12-17T10-00-00.employees-worker-kinds` with FORCE row level security lifted from
 * `employees` and `deel_workers`, and records it as applied so the migrator skips it.
 *
 * That migration adds foreign keys from `employees`. Adding a foreign key checks the existing rows
 * with a query that joins the two tables, and both tables FORCE row level security, so their
 * policies apply to the owner as well. The migrator connects as that owner in production and has no
 * tenant session, so `get_current_business_id()` raised and the migration failed ("No business
 * context set"). CI migrates as a superuser, which skips row level security, so it passed there.
 *
 * Migrations already in `main` are never edited (`migration:check-conflicts`), so this one runs
 * first and does the work instead: the same SQL, imported rather than copied, between NO FORCE and
 * FORCE, as `2026-12-12T12-00-00.one-business-start-date` does for its data steps. It is one
 * transaction, so no other session sees the tables without FORCE, and if any step fails nothing of
 * it stays, including the record that skips the original.
 *
 * Where the original already ran (a database migrated as a superuser before this existed), this
 * does nothing.
 *
 * Rolling back by hand: see `2026-12-17T10-00-00.employees-worker-kinds`, then delete both names
 * from `accounter_schema.migration`.
 */
export default {
  name: '2026-12-17T09-59-00.employees-worker-kinds-under-force-rls.sql',
  run: async ({ sql, connection }) => {
    const alreadyApplied = await connection.maybeOneFirst(sql`
      SELECT true FROM accounter_schema.migration WHERE "name" = ${employeesWorkerKinds.name}
    `);
    if (alreadyApplied === true) {
      return;
    }

    await connection.query(sql`
      ALTER TABLE accounter_schema.employees NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.deel_workers NO FORCE ROW LEVEL SECURITY;
    `);

    const result = await employeesWorkerKinds.run({ sql, connection });
    if (result) {
      await connection.query(result);
    }

    await connection.query(sql`
      ALTER TABLE accounter_schema.employees FORCE ROW LEVEL SECURITY;
      ALTER TABLE accounter_schema.deel_workers FORCE ROW LEVEL SECURITY;
    `);

    await connection.query(sql`
      INSERT INTO accounter_schema.migration ("name", "hash")
      VALUES (${employeesWorkerKinds.name}, ${employeesWorkerKinds.name})
      ON CONFLICT ("name") DO NOTHING
    `);
  },
} satisfies MigrationExecutor;
