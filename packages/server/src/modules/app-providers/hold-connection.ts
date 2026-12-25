import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient } from 'pg';
import { getLogger, LOG_SCOPES } from '../../observability/log.js';

// Lines about connections share the `db` module with the pool's, as in `tenant-db-client.ts`.
const { log } = getLogger(import.meta.url, { module: LOG_SCOPES.db });

export interface HeldConnection {
  client: PoolClient;
  /** Whether the connection has dropped, and with it its open transaction and its locks. */
  isLost: () => boolean;
  /** Gives the connection back. The pool closes it if it is lost or `broken`, else keeps it. */
  release: (broken?: Error | boolean) => void;
}

/**
 * Takes a connection from the pool for work that needs one to itself, such as a transaction or a
 * session lock.
 *
 * Use it instead of `pool.connect()`. The pool listens only to the connections it holds, so whoever
 * takes one has to listen to it: when a connection drops and nobody does, the `error` it emits
 * stops the whole process, for every tenant (`uncaughtException` in `index.ts`).
 */
export async function holdConnection(pool: Pool): Promise<HeldConnection> {
  let lost: Error | undefined;
  // Bound to the caller's log context: a socket's events run in that of whoever opened it.
  const onError = AsyncLocalStorage.bind((error: Error & { code?: string }) => {
    if (lost) {
      // A dropped connection reports twice: Postgres's reason, then the end of the socket.
      return;
    }
    lost = error;
    log('error', 'db-checked-out-client-error', {
      detail: 'discarding connection',
      code: error.code ?? null,
      message: error.message,
    });
  });

  const client = await new Promise<PoolClient>((resolve, reject) => {
    // The callback runs as the pool stops listening. After an `await pool.connect()` it would be a
    // moment later, and a connection that Postgres ends as it opens can report it in between.
    pool.connect((error, connection) => {
      if (!connection) {
        reject(error);
        return;
      }
      connection.on('error', onError);
      resolve(connection);
    });
  });

  return {
    client,
    isLost: () => lost !== undefined,
    release: broken => {
      client.release(lost ?? broken);
      client.off('error', onError);
    },
  };
}
