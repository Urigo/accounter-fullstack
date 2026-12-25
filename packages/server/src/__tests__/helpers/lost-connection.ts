import { setTimeout as sleep } from 'node:timers/promises';
import { Pool, type PoolClient } from 'pg';
import { pgTypeParsers } from '../../shared/helpers/pg-type-parsers.js';
import { connectTestDb } from './db-connection.js';
import { testDbConfig } from './test-db-config.js';

/** The Postgres process that serves a connection. */
export async function backendPid(connection: Pick<PoolClient, 'query'>): Promise<number> {
  const { rows } = await connection.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  return rows[0].pid;
}

/** Has Postgres end a connection, asked from another one, and waits until its process is gone. */
export async function terminateBackend(pid: number): Promise<void> {
  const pool = await connectTestDb();
  await pool.query('SELECT pg_terminate_backend($1, 5000)', [pid]);
}

/** Drops a connection that is between two statements, and waits until its client has noticed. */
export async function dropConnection(client: PoolClient): Promise<void> {
  const noticed = new Promise<void>(resolve => {
    client.once('end', resolve);
  });
  await terminateBackend(await backendPid(client));
  // When nobody listens for the client's `error`, the exception it raises keeps `end` from coming.
  await Promise.race([noticed, sleep(1000)]);
}

/**
 * A pool of the test's own, for connections that get dropped: other suites use the shared one.
 * The caller ends it.
 *
 * @param dropAt - drops one connection by itself: the first to reach a statement that starts with
 * this text, right before it sends the statement or right after the result arrives.
 */
export function createDroppablePool(dropAt?: { before: string } | { after: string }): Pool {
  const pool = new Pool({ ...testDbConfig, max: 4, types: pgTypeParsers });
  // As on the server: a connection may still report its end when the pool already has it back.
  pool.on('error', () => undefined);
  if (!dropAt) {
    return pool;
  }

  const statement = 'before' in dropAt ? dropAt.before : dropAt.after;
  let dropped = false;
  pool.on('connect', client => {
    const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
    client.query = (async (...args: unknown[]) => {
      const [text] = args;
      if (dropped || typeof text !== 'string' || !text.trimStart().startsWith(statement)) {
        return query(...args);
      }
      dropped = true;
      if ('before' in dropAt) {
        await dropConnection(client);
        return query(...args);
      }
      const result = await query(...args);
      await dropConnection(client);
      return result;
    }) as typeof client.query;
  });
  return pool;
}

/**
 * Runs `run` and returns the exceptions that nobody caught meanwhile. On the server each of them
 * shuts the process down (`uncaughtException` in `index.ts`). Vitest's own handlers are set aside
 * for the time, so a test can assert on them instead of the whole run failing.
 */
export async function uncaughtExceptionsDuring(run: () => Promise<unknown>): Promise<unknown[]> {
  const uncaught: unknown[] = [];
  const record = (error: unknown) => {
    uncaught.push(error);
  };
  const others = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', record);
  try {
    await run();
    // A dropped connection reports twice: Postgres's message, then the end of the socket.
    await sleep(50);
  } finally {
    process.off('uncaughtException', record);
    for (const listener of others) {
      process.on('uncaughtException', listener);
    }
  }
  return uncaught;
}
