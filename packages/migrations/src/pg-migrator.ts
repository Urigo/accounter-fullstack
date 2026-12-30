import { setTimeout as sleep } from 'node:timers/promises';
import { sql, type DatabasePool, type DatabaseTransactionConnection } from 'slonik';

export type MigrationExecutor = {
  name: string;
  noTransaction?: boolean;
  /**
   * You can either return a SQL query to run or instead use the connection within the function to run custom logic.
   * You can also return an array of named steps so you can see the progress in the logs.
   */
  run: (args: {
    sql: typeof sql.unsafe;
    connection: DatabaseTransactionConnection | DatabasePool;
  }) => Promise<void> | ReturnType<typeof sql.unsafe> | Promise<ReturnType<typeof sql.unsafe>>;
};

const seedMigrationsIfNotExists = async (args: { connection: DatabasePool }) => {
  await args.connection.query(sql.unsafe`
    CREATE SCHEMA IF NOT EXISTS accounter_schema;
  `);
  await args.connection.query(sql.unsafe`
    CREATE TABLE IF NOT EXISTS accounter_schema.migration (
      "name" text NOT NULL,
      "hash" text NOT NULL,
      "date" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "migration_pkey" PRIMARY KEY (name)
    );
  `);
};

async function runMigration(
  connection: DatabaseTransactionConnection | DatabasePool,
  migration: MigrationExecutor,
) {
  const exists = await connection.maybeOneFirst(sql.unsafe`
    SELECT true
    FROM
      accounter_schema.migration
    WHERE
      "name" = ${migration.name}
  `);

  if (exists === true) {
    return;
  }

  const startTime = Date.now();
  console.log(`Running migration: ${migration.name}`);

  const result = await migration.run({ sql: sql.unsafe, connection });
  if (result) {
    await connection.query(result);
  }

  // TODO: hash verification (but tbh nobody cares about that)
  await connection.query(sql.unsafe`
    INSERT INTO accounter_schema.migration ("name", "hash")
    VALUES (${migration.name}, ${migration.name});
  `);
  const finishTime = Date.now();
  const delta = finishTime - startTime;

  console.log(`Finished in ${convertMsToTime(delta)}`);
}

/** What Postgres reports when it did not give a lock in time. */
const LOCK_NOT_AVAILABLE = '55P03';
const LOCK_TRIES = 10;

/**
 * Runs a migration completely or not at all.
 *
 * The version before still serves users meanwhile. A change to a table waits until nobody uses that
 * table, and whoever comes after waits behind it. So it gives up soon, lets them pass, and tries
 * again.
 */
async function runInTransaction(
  slonik: DatabasePool,
  migration: MigrationExecutor,
  lockTimeoutMs: number,
) {
  for (let tries = 1; ; tries++) {
    try {
      return await slonik.transaction(async connection => {
        await connection.query(
          sql.unsafe`SELECT set_config('lock_timeout', ${String(lockTimeoutMs)}, true)`,
        );
        await runMigration(connection, migration);
      });
    } catch (error) {
      if ((error as { code?: string }).code !== LOCK_NOT_AVAILABLE || tries === LOCK_TRIES) {
        throw error;
      }
      console.log(`Something it changes is in use. Trying ${migration.name} again soon.`);
      await sleep(lockTimeoutMs);
    }
  }
}

export async function runMigrations(args: {
  slonik: DatabasePool;
  migrations: Array<MigrationExecutor>;
  runTo?: string;
  /** How long a migration waits for a table that is in use, and then pauses before it tries again. */
  lockTimeoutMs?: number;
}) {
  console.log('Running PG migrations.');

  await seedMigrationsIfNotExists({ connection: args.slonik });

  for (const migration of args.migrations) {
    if (migration.noTransaction) {
      // Such as CREATE INDEX CONCURRENTLY, which blocks nobody, and leaves a broken index behind
      // when it is interrupted. So it may wait.
      await runMigration(args.slonik, migration);
    } else {
      await runInTransaction(args.slonik, migration, args.lockTimeoutMs ?? 10_000);
    }

    if (args.runTo && args.runTo === migration.name) {
      console.log(`reached migration '${migration.name}'. Stopping.`);
      break;
    }
  }

  console.log('Done.');
}

function padTo2Digits(num: number) {
  return num.toString().padStart(2, '0');
}

function convertMsToTime(milliseconds: number) {
  if (milliseconds < 1000) {
    return `${milliseconds}ms`;
  }
  const ms = milliseconds % 1000;
  const seconds = Math.floor(milliseconds / 1000) % 60;
  const minutes = Math.floor(seconds / 60) % 60;
  const hours = Math.floor(minutes / 60);

  if (hours === 0) {
    if (minutes === 0) {
      return `${seconds}.${ms}s`;
    }

    return `${minutes}:${padTo2Digits(seconds)}.${ms}min`;
  }

  return `${hours}:${padTo2Digits(minutes)}:${padTo2Digits(seconds)}.${ms}h`;
}
