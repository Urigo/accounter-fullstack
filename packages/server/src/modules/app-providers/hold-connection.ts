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

/** Names the reason, which the next statement on the connection does not: it only fails. */
function logDrop(error: Error & { code?: string }): void {
  log('error', 'db-checked-out-client-error', {
    detail: 'discarding connection',
    code: error.code ?? null,
    message: error.message,
  });
}

/**
 * Listens to every connection of a pool for as long as it is open, so that one that drops never
 * stops the process. Call it once, where the pool is created.
 *
 * An `error` that nobody hears is an `uncaughtException`, which shuts the server down for every
 * tenant (`index.ts`). The pool listens only to the connections it holds, and whoever awaits
 * `pool.connect()` can only start a moment after the pool stopped. A connection that Postgres ends
 * as it opens can report it in between.
 *
 * All that is left to do then is to log it: the next statement on the connection fails, and the pool
 * closes a broken connection when it gets it back.
 */
export function listenToConnections(pool: Pool): void {
  pool.on('connect', client => {
    client.on('error', error => {
      // Otherwise the pool, or whoever has the connection, listens too and reports it.
      if (client.listenerCount('error') === 1) {
        logDrop(error);
      }
    });
  });
}

/**
 * Takes a connection from the pool for work that needs one to itself, such as a transaction or a
 * session lock.
 *
 * Use it instead of `pool.connect()`: when the connection drops, this logs why, lets the holder know
 * (`isLost`) and has the pool close it.
 */
export async function holdConnection(pool: Pool): Promise<HeldConnection> {
  let lost: Error | undefined;
  // Bound to the caller's log context: a socket's events run in that of whoever opened it.
  const onError = AsyncLocalStorage.bind((error: Error) => {
    if (lost) {
      // A dropped connection reports twice: Postgres's reason, then the end of the socket.
      return;
    }
    lost = error;
    logDrop(error);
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
