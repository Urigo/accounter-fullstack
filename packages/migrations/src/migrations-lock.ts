import { setTimeout as sleep } from 'node:timers/promises';
import { sql, type DatabasePool } from 'slonik';

/** Names the lock in Postgres. Any number does, as long as every migrator uses the same one. */
export const MIGRATIONS_LOCK = 2_226_868_371;

/**
 * Runs `task` while no other migrator works on this database.
 *
 * A new version starts on several servers at once, and each of them applies the migrations first
 * (`docker/start-server.sh`). One gets the lock; the others wait, and then find nothing left to do.
 *
 * The lock belongs to a connection of its own, so Postgres gives it up by itself when the process
 * dies. It asks again and again instead of waiting inside Postgres, where the pool's statement
 * timeout would end the wait before a long migration is over.
 */
export async function withMigrationsLock<T>(
  pool: DatabasePool,
  task: () => Promise<T>,
  askEveryMs = 1000,
): Promise<T> {
  return pool.connect(async connection => {
    const takeLock = () =>
      connection.oneFirst(sql.unsafe`SELECT pg_try_advisory_lock(${MIGRATIONS_LOCK}::bigint)`);

    if (!(await takeLock())) {
      console.log('Another migrator is at work on this database. Waiting until it is done.');
      do {
        await sleep(askEveryMs);
      } while (!(await takeLock()));
    }

    try {
      return await task();
    } finally {
      await connection.query(sql.unsafe`SELECT pg_advisory_unlock(${MIGRATIONS_LOCK}::bigint)`);
    }
  });
}
