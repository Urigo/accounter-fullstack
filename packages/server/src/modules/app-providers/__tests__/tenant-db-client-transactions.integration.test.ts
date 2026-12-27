import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../__tests__/helpers/db-connection.js';
import type { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../db.provider.js';
import { TenantAwareDBClient } from '../tenant-db-client.js';

/**
 * What a `transaction()` leaves in a real Postgres when it is rolled back, or a scope in it is,
 * while other scopes nested in it are still open.
 */

let pool: Pool;
let client: TenantAwareDBClient;
const TABLE = `transactions_test_${randomUUID().replaceAll('-', '_')}`;
const INSERT = `INSERT INTO public.${TABLE} (label) VALUES ($1)`;

/** A request-scoped client, as a GraphQL operation gets one. */
function requestClient(): TenantAwareDBClient {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: randomUUID() },
        user: { userId: 'api-key:test', roleId: 'admin', permissions: [] },
      }),
  } as unknown as AuthContextProvider;
  const context = {
    dbRequest: {
      clientsToDispose: [],
      executionInFlight: true,
      disposed: false,
      requestId: 'transactions-test',
      operationName: null,
    },
  } as unknown as GraphQLModules.GlobalContext;
  return new TenantAwareDBClient(new DBProvider(pool), authContextProvider, context);
}

/** The labels saved, as another connection sees them. */
async function saved(): Promise<string[]> {
  const { rows } = await pool.query<{ label: string }>(
    `SELECT label FROM public.${TABLE} ORDER BY label`,
  );
  return rows.map(row => row.label);
}

/** Starts a scope that writes `<label> 1`, waits for `finish()`, and writes `<label> 2`. */
function startScope(label: string) {
  let finish!: () => void;
  let started!: () => void;
  const finished = new Promise<void>(resolve => (finish = resolve));
  const written = new Promise<void>(resolve => (started = resolve));
  const scope = client.transaction(async connection => {
    await connection.query(INSERT, [`${label} 1`]);
    started();
    await finished;
    await connection.query(INSERT, [`${label} 2`]);
  });
  scope.catch(() => undefined);
  return { scope, written, finish };
}

beforeAll(async () => {
  pool = await connectTestDb();
  await pool.query(`CREATE TABLE public.${TABLE} (label text PRIMARY KEY)`);
});

afterAll(async () => {
  await pool.query(`DROP TABLE IF EXISTS public.${TABLE}`);
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

beforeEach(() => {
  client = requestClient();
});

afterEach(async () => {
  await client.dispose();
  await pool.query(`TRUNCATE public.${TABLE}`);
});

describe('TenantAwareDBClient transactions against Postgres', () => {
  it('saves nothing of a transaction that failed with nested scopes open', async () => {
    let open!: ReturnType<typeof startScope>;
    let waiting!: ReturnType<typeof startScope>;
    await expect(
      client.transaction(async () => {
        await client.query(INSERT, ['outer']);
        open = startScope('open');
        waiting = startScope('waiting');
        await open.written;
        throw new Error('the transaction failed');
      }),
    ).rejects.toThrow('the transaction failed');

    // The same request goes on with other work, on the same connection.
    await client.transaction(async connection => {
      await connection.query(INSERT, ['next']);
      open.finish();
      waiting.finish();
      await Promise.allSettled([open.scope, waiting.scope]);
    });
    await client.dispose();

    expect(await saved()).toEqual(['next']);
    for (const { scope } of [open, waiting]) {
      await expect(scope).rejects.toMatchObject({ extensions: { code: 'TRANSACTION_ENDED' } });
    }
  });

  it('saves a nested scope that was still open when the transaction around it succeeded', async () => {
    let open!: ReturnType<typeof startScope>;
    await client.transaction(async () => {
      open = startScope('open');
      await open.written;
      setImmediate(open.finish);
    });

    await open.scope;
    expect(await saved()).toEqual(['open 1', 'open 2']);
  });

  it('saves a transaction without the nested scope that failed, and all that was open in it', async () => {
    await client.transaction(async () => {
      await client.query(INSERT, ['outer']);
      let inner!: ReturnType<typeof startScope>;
      await expect(
        client.transaction(async () => {
          await client.query(INSERT, ['nested']);
          inner = startScope('inner');
          await inner.written;
          throw new Error('the nested scope failed');
        }),
      ).rejects.toThrow('the nested scope failed');

      inner.finish();
      await expect(inner.scope).rejects.toMatchObject({
        extensions: { code: 'TRANSACTION_ENDED' },
      });
    });

    expect(await saved()).toEqual(['outer']);
  });

  it('fails a transaction that went on after one of its statements had failed', async () => {
    const swallow = () => undefined;
    await expect(
      client.transaction(async () => {
        await client.transaction(() => Promise.reject(new Error('nested'))).catch(swallow);
        await client.query(INSERT, ['a']);
        // Postgres refuses everything after this one, the savepoint of the next scope included
        await client.query(INSERT, ['a']).catch(swallow);
        await client.transaction(() => client.query(INSERT, ['b'])).catch(swallow);
      }),
    ).rejects.toMatchObject({ extensions: { code: 'TRANSACTION_NOT_COMMITTED' } });

    expect(await saved()).toEqual([]);
  });
});
