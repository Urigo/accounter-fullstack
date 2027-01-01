import type { Pool } from 'pg';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../__tests__/helpers/db-connection.js';
import { DBProvider } from '../db.provider.js';

describe('DBProvider.transaction', () => {
  let pool: Pool;
  let db: DBProvider;

  beforeAll(async () => {
    pool = await connectTestDb();
    db = new DBProvider(pool);
  });

  it('saves nothing when a step fails', async () => {
    const table = 'accounter_schema.auth_rate_limits';
    const bucket = `test:${crypto.randomUUID()}`;
    const failing = db.transaction(async client => {
      await client.query(`INSERT INTO ${table} (bucket, window_start) VALUES ($1, NOW())`, [bucket]);
      throw new Error('a later step');
    });
    await expect(failing).rejects.toThrow('a later step');
    const { rows } = await pool.query(`SELECT 1 FROM ${table} WHERE bucket = $1`, [bucket]);
    expect(rows).toEqual([]);
  });

  it('can be one that may only read', async () => {
    const writing = db.transaction(
      client => client.query('CREATE TABLE accounter_schema.never_made (id INTEGER)'),
      { readOnly: true },
    );
    await expect(writing).rejects.toThrow('read-only transaction');
  });

  // pg reports a lost connection as an event. One that nobody listens to ends the process, and here
  // it fails the run.
  it('outlives its connection, which the next one does not get', async () => {
    let lost = 0;
    const cutOff = db.transaction(async client => {
      const { rows } = await client.query<{ pid: number }>('SELECT PG_BACKEND_PID() AS pid');
      lost = rows[0].pid;
      await pool.query('SELECT PG_TERMINATE_BACKEND($1)', [lost]);
      // Between two queries, where only the event tells of it.
      await vi.waitFor(() => expect(client.query('SELECT 1')).rejects.toThrow());
      await client.query('SELECT 1');
    });
    await expect(cutOff).rejects.toThrow();
    const pids = await Promise.all(
      [1, 2, 3].map(() =>
        db.transaction(async client => {
          const { rows } = await client.query<{ pid: number }>('SELECT PG_BACKEND_PID() AS pid');
          return rows[0].pid;
        }),
      ),
    );
    expect(pids).not.toContain(lost);
  });
});
