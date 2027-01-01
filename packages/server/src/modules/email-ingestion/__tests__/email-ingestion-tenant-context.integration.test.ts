import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  backendPid,
  createDroppablePool,
  dropConnection,
  uncaughtExceptionsDuring,
} from '../../../__tests__/helpers/lost-connection.js';
import { withTenantContext } from '../helpers/email-ingestion-tenant-context.helper.js';

describe('withTenantContext when Postgres drops its connection', () => {
  const TENANT = randomUUID();
  let pool: Pool;

  beforeEach(() => {
    pool = createDroppablePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  const currentTenant = async (client: PoolClient) => {
    const { rows } = await client.query<{ tenant: string }>(
      `SELECT current_setting('app.current_business_id') AS tenant`,
    );
    return rows[0].tenant;
  };

  it.each([
    [
      'during the work',
      async (client: PoolClient) => {
        await dropConnection(client);
        return currentTenant(client);
      },
    ],
    [
      // Nothing is in doubt here: pg does not send a COMMIT on a connection it knows to be lost
      'after the work, before the COMMIT',
      async (client: PoolClient) => {
        const tenant = await currentTenant(client);
        await dropConnection(client);
        return tenant;
      },
    ],
  ])('runs the work again on another connection: dropped %s', async (_when, loseConnection) => {
    const pids: number[] = [];
    let result: string | undefined;

    const uncaught = await uncaughtExceptionsDuring(async () => {
      result = await withTenantContext(pool, TENANT, async client => {
        pids.push(await backendPid(client));
        return pids.length === 1 ? loseConnection(client) : currentTenant(client);
      });
    });

    expect(uncaught).toEqual([]);
    expect(result).toBe(TENANT);
    expect(new Set(pids).size).toBe(2);
    // The pool did not keep the lost connection
    expect(await backendPid(pool)).toBe(pids[1]);
  });
});
