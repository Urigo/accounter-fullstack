import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations, type MigrationExecutor } from '../pg-migrator.js';

const TEST_DB_NAME = `accounter_migration_test_beside_users_${Date.now()}`;
const LOCK_TIMEOUT_MS = 100;

const addColumn = (name: string): MigrationExecutor => ({
  name,
  run: () => sql.unsafe`ALTER TABLE in_use ADD COLUMN ${sql.identifier([name])} int`,
});

/** Uses the table, in a transaction that lasts until the returned function is called. */
async function use(pool: DatabasePool): Promise<() => Promise<void>> {
  const { promise: isUsed, resolve: used } = Promise.withResolvers<void>();
  const { promise: isDone, resolve: done } = Promise.withResolvers<void>();
  const using = pool.transaction(async connection => {
    await connection.query(sql.unsafe`SELECT * FROM in_use`);
    used();
    await isDone;
  });
  await isUsed;
  return () => {
    done();
    return using;
  };
}

describe('migrations while the version before serves users', () => {
  let rootPool: DatabasePool;
  let migrator: DatabasePool;
  let users: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the migrations beside users suite');
    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }));
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    const uri = createConnectionString({ ...env.postgres, db: TEST_DB_NAME });
    migrator = await createPool(uri);
    // A user who waits longer than this waits behind the migration.
    users = await createPool(uri, { statementTimeout: 2000 });
    await users.query(sql.unsafe`CREATE TABLE in_use (id int)`);
  });

  afterAll(async () => {
    await users?.end();
    await migrator?.end();
    await rootPool?.query(
      sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])} WITH (FORCE)`,
    );
    await rootPool?.end();
  });

  it('lets other users pass while a table is in use, and changes it afterwards', async () => {
    const stopUsing = await use(users);
    const migrating = runMigrations({
      slonik: migrator,
      migrations: [addColumn('later')],
      lockTimeoutMs: LOCK_TIMEOUT_MS,
    });

    try {
      // Asks all the time, so some of these come while the migration waits for the table.
      const end = Date.now() + 5 * LOCK_TIMEOUT_MS;
      while (Date.now() < end) {
        await users.query(sql.unsafe`SELECT * FROM in_use`);
      }
    } finally {
      await stopUsing();
      await migrating;
    }
    await users.query(sql.unsafe`SELECT later FROM in_use`);
  });

  it('fails in the end when the table is never free, and leaves nothing behind', async () => {
    const stopUsing = await use(users);
    await expect(
      runMigrations({ slonik: migrator, migrations: [addColumn('never')], lockTimeoutMs: 20 }),
    ).rejects.toThrow('canceling statement due to lock timeout');
    await stopUsing();

    await expect(
      users.maybeOne(sql.unsafe`SELECT 1 FROM accounter_schema.migration WHERE name = 'never'`),
    ).resolves.toBeNull();
  });

  it('does not hurry a migration that runs outside a transaction', async () => {
    let timeout: unknown;
    await runMigrations({
      slonik: migrator,
      migrations: [
        {
          name: 'without-transaction',
          noTransaction: true,
          run: async ({ sql, connection }) => {
            timeout = await connection.oneFirst(sql`SHOW lock_timeout`);
          },
        },
      ],
      lockTimeoutMs: LOCK_TIMEOUT_MS,
    });
    expect(timeout).toBe('0');
  });
});
