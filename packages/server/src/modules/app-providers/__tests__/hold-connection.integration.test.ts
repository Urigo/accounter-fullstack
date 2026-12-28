import type { Pool, PoolClient } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  backendPid,
  createDroppablePool,
  dropConnection,
  terminateBackend,
  uncaughtExceptionsDuring,
} from '../../../__tests__/helpers/lost-connection.js';
import { holdConnection, listenToConnections } from '../hold-connection.js';

/** The log lines so far that say why a connection dropped, which the caller keeps off the screen. */
function dropsLogged(stdout: MockInstance<typeof process.stdout.write>): string[] {
  return stdout.mock.calls
    .map(([chunk]) => String(chunk))
    .filter(line => line.includes('"db-checked-out-client-error"'));
}

describe('listenToConnections', () => {
  let pool: Pool;

  beforeEach(() => {
    pool = createDroppablePool();
    listenToConnections(pool);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await pool.end();
  });

  it('keeps the process running when a connection drops that its holder does not listen to', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

    const uncaught = await uncaughtExceptionsDuring(async () => {
      const client = await pool.connect();
      await dropConnection(client);
      // The holder finds out from its next statement
      await expect(client.query('SELECT 1')).rejects.toThrow(/connection/i);
      client.release();
    });

    expect(uncaught).toEqual([]);
    expect(pool.totalCount).toBe(0);
    expect(dropsLogged(stdout)[0]).toContain('terminating connection due to administrator command');
  });

  it('leaves it to a holder that listens to report a drop', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const { client, release } = await holdConnection(pool);
    await dropConnection(client);
    release();

    expect(dropsLogged(stdout)).toHaveLength(1);
  });
});

describe('holdConnection', () => {
  let pool: Pool;

  beforeEach(() => {
    pool = createDroppablePool();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await pool.end();
  });

  it.each([
    ['between two statements', dropConnection],
    [
      'while a statement runs',
      async (client: PoolClient) => {
        const pid = await backendPid(client);
        await Promise.all([
          expect(client.query('SELECT pg_sleep(30)')).rejects.toThrow('terminating connection'),
          terminateBackend(pid),
        ]);
      },
    ],
  ])('outlives a connection that drops %s, and has the pool close it', async (_when, drop) => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

    const uncaught = await uncaughtExceptionsDuring(async () => {
      const { client, isLost, release } = await holdConnection(pool);
      expect(isLost()).toBe(false);
      await drop(client);
      await expect(client.query('SELECT 1')).rejects.toThrow(/connection/i);
      expect(isLost()).toBe(true);
      release();
    });

    expect(uncaught).toEqual([]);
    expect(pool.totalCount).toBe(0);
    expect(dropsLogged(stdout)).toHaveLength(1);
  });

  it('knows of a connection that Postgres ends as it opens', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const endingPool = createDroppablePool('opening');

    const uncaught = await uncaughtExceptionsDuring(async () => {
      const { isLost, release } = await holdConnection(endingPool);
      expect(isLost()).toBe(true);
      release();
    });

    expect(uncaught).toEqual([]);
    expect(endingPool.totalCount).toBe(0);
    await endingPool.end();
  });

  it('gives a working connection back without its listener', async () => {
    const { client, isLost, release } = await holdConnection(pool);
    const pid = await backendPid(client);
    release();

    expect(isLost()).toBe(false);
    expect(await backendPid(pool)).toBe(pid);
    // The pool's own, which it adds to a connection that is back
    expect(client.listenerCount('error')).toBe(1);
  });

  it('has the pool close a connection that its holder calls broken', async () => {
    const { release } = await holdConnection(pool);
    release(true);

    expect(pool.totalCount).toBe(0);
  });
});
