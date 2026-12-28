import { sql, type DatabasePool } from 'slonik';
import type { MigrationExecutor } from '../../pg-migrator.js';

/**
 * Runs migrations the way production does: as a role that owns the schema and is no superuser, so
 * forced row-level security applies to it and hides the rows of every table a migration forgets to
 * open. The dev database and CI connect as a superuser, which would never notice.
 */

/** Creates `role` and makes it the owner of the schema and of everything in it. */
export async function giveSchemaToRole(pool: DatabasePool, role: string): Promise<void> {
  await pool.query(sql.unsafe`CREATE ROLE ${sql.identifier([role])} NOSUPERUSER NOBYPASSRLS`);
  await pool.transaction(async connection => {
    await connection.query(sql.unsafe`SELECT set_config('test.owner', ${role}, TRUE)`);
    await connection.query(sql.unsafe`
      DO $$
      DECLARE
        v_statement TEXT;
      BEGIN
        FOR v_statement IN
          SELECT FORMAT('ALTER SCHEMA accounter_schema OWNER TO %I', CURRENT_SETTING('test.owner'))
          UNION ALL
          SELECT FORMAT('ALTER TABLE %s OWNER TO %I', oid::REGCLASS, CURRENT_SETTING('test.owner'))
          FROM pg_class
          WHERE relnamespace = 'accounter_schema'::REGNAMESPACE AND relkind IN ('r', 'p', 'v', 'm')
          UNION ALL
          SELECT FORMAT('ALTER FUNCTION %s OWNER TO %I', oid::REGPROCEDURE, CURRENT_SETTING('test.owner'))
          FROM pg_proc
          WHERE pronamespace = 'accounter_schema'::REGNAMESPACE
        LOOP
          EXECUTE v_statement;
        END LOOP;
      END $$;
    `);
  });
}

/** Runs one migration as `role`, in a transaction, as the migrator does. */
export async function runMigrationAs(
  pool: DatabasePool,
  role: string,
  migration: MigrationExecutor,
): Promise<void> {
  await pool.transaction(async connection => {
    await connection.query(sql.unsafe`SET LOCAL ROLE ${sql.identifier([role])}`);
    const query = migration.run({ sql: sql.unsafe, connection });
    await connection.query(query as ReturnType<typeof sql.unsafe>);
  });
}

/** Drops the role; call it after the database that uses it is gone. */
export async function dropRole(rootPool: DatabasePool, role: string): Promise<void> {
  await rootPool.query(sql.unsafe`DROP ROLE IF EXISTS ${sql.identifier([role])}`);
}
