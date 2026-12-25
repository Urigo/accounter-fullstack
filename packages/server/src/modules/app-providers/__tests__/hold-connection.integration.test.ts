import type { Pool, PoolClient } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backendPid,
  createDroppablePool,
  dropConnection,
  terminateBackend,
  uncaughtExceptionsDuring,
} from '../../../__tests__/helpers/lost-connection.js';
import { holdConnection } from '../hold-connection.js';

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
    const lines = stdout.mock.calls.map(([chunk]) => String(chunk));
    expect(lines.filter(line => line.includes('"db-checked-out-client-error"'))).toHaveLength(1);
  });

  it('listens from the moment the pool hands the connection over', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const { client, release } = await holdConnection(pool);
    release();

    const uncaught = await uncaughtExceptionsDuring(async () => {
      // The pool hands its idle connection over in the next tick, and stops listening to it. The
      // tick after that comes before anything that awaits the connection goes on.
      const held = holdConnection(pool);
      process.nextTick(() => client.emit('error', new Error('terminating connection')));

      expect((await held).isLost()).toBe(true);
      (await held).release();
    });

    expect(uncaught).toEqual([]);
    expect(pool.totalCount).toBe(0);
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
