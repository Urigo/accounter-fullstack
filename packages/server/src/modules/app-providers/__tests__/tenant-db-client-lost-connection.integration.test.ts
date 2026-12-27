import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import DataLoader from 'dataloader';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../__tests__/helpers/db-connection.js';
import {
  createDroppablePool,
  dropConnection,
  uncaughtExceptionsDuring,
} from '../../../__tests__/helpers/lost-connection.js';
import type { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../db.provider.js';
import { listenToConnections } from '../hold-connection.js';
import { TenantAwareDBClient } from '../tenant-db-client.js';

/**
 * What a request is told when Postgres drops its connection: a write that was not saved fails, and
 * so does, at once, every statement of a transaction that is lost.
 */

const TABLE = `public.lost_connection_test_${randomUUID().replaceAll('-', '_')}`;
const NOT_COMMITTED = {
  message: 'The transaction could not be committed; nothing was saved.',
  extensions: { code: 'TRANSACTION_NOT_COMMITTED' },
};

let sharedPool: Pool;
let lastId = 0;
const pools: Pool[] = [];
const clients: TenantAwareDBClient[] = [];

/** A client over a pool of its own: a request's, or the one of work that no live request owns. */
function createClient(
  options: { inRequest?: boolean; dropAt?: Parameters<typeof createDroppablePool>[0] } = {},
): TenantAwareDBClient {
  const pool = createDroppablePool(options.dropAt);
  listenToConnections(pool); // As `index.ts` does
  pools.push(pool);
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
      requestId: 'lost-connection-test',
      operationName: null,
    },
  } as unknown as GraphQLModules.GlobalContext;
  const client = new TenantAwareDBClient(
    new DBProvider(pool),
    authContextProvider,
    (options.inRequest ?? true) ? context : undefined,
  );
  clients.push(client);
  return client;
}

const insert = (db: TenantAwareDBClient, id: number, parent: number | null = null) =>
  db.query(`INSERT INTO ${TABLE} (id, parent) VALUES ($1, $2)`, [id, parent]);

/** The saved rows, from the given one on, as another connection sees them. */
async function savedSince(first: number): Promise<number[]> {
  const { rows } = await sharedPool.query<{ id: number }>(
    `SELECT id FROM ${TABLE} WHERE id >= $1 ORDER BY id`,
    [first],
  );
  return rows.map(row => row.id);
}

beforeAll(async () => {
  sharedPool = await connectTestDb();
  await sharedPool.query(`
    CREATE TABLE ${TABLE} (
      id int PRIMARY KEY,
      parent int REFERENCES ${TABLE} (id) DEFERRABLE INITIALLY DEFERRED
    )
  `);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(clients.splice(0).map(client => client.dispose()));
  // Waits for every connection to be back, so one that was lost and never given back fails here.
  await Promise.all(pools.splice(0).map(pool => pool.end()));
});

afterAll(async () => {
  await sharedPool.query(`DROP TABLE IF EXISTS ${TABLE}`);
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe.each([
  ['in a request', true],
  ['outside a live request', false],
])('a stand-alone statement %s', (_where, inRequest) => {
  it.each([
    ['right before its COMMIT', { before: 'COMMIT' }],
    ['right after its result', { after: 'INSERT' }],
  ])('fails when it is a write whose connection drops %s', async (_when, dropAt) => {
    const db = createClient({ inRequest, dropAt });
    const id = ++lastId;

    await expect(insert(db, id)).rejects.toMatchObject(NOT_COMMITTED);
    expect(await savedSince(id)).toEqual([]);

    // The next one gets a connection that works
    await expect(insert(db, id)).resolves.toMatchObject({ rowCount: 1 });
    expect(await savedSince(id)).toEqual([id]);
  });

  it('fails when it is a write that Postgres refuses to commit', async () => {
    const db = createClient({ inRequest });
    const id = ++lastId;

    // The foreign key is deferred, so the INSERT succeeds and the COMMIT does not
    await expect(insert(db, id, -1)).rejects.toMatchObject(NOT_COMMITTED);
    expect(await savedSince(id)).toEqual([]);
  });
});

it('answers a read whose connection drops after the result', async () => {
  const db = createClient({ inRequest: false, dropAt: { before: 'COMMIT' } });

  await expect(db.query('SELECT 1 AS v')).resolves.toMatchObject({ rows: [{ v: 1 }] });
});

it('fails a statement, not the process, when Postgres ends its connection as it opens', async () => {
  const db = createClient({ dropAt: 'opening' });
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

  const uncaught = await uncaughtExceptionsDuring(async () => {
    await expect(db.query('SELECT 1')).rejects.toThrow(/connection/i);
  });

  expect(uncaught).toEqual([]);
  // The statement's error does not say why
  const logged = stdout.mock.calls.map(([chunk]) => String(chunk)).join('');
  expect(logged).toContain('terminating connection due to administrator command');
  // The next one gets a connection that works
  await expect(db.query('SELECT 1 AS v')).resolves.toMatchObject({ rows: [{ v: 1 }] });
});

describe('a transaction() scope whose connection drops', () => {
  /** What a statement came to, or that it was still waiting after two seconds. */
  const outcomeOf = (statement: Promise<unknown>) =>
    Promise.race([
      statement.then(
        () => 'answered',
        (error: unknown) => error,
      ),
      sleep(2000, 'still waiting'),
    ]);

  it.each<[string, (db: TenantAwareDBClient) => Promise<unknown>]>([
    ['a read', db => db.query('SELECT 1')],
    ['a write', db => insert(db, ++lastId)],
    [
      'a DataLoader',
      db =>
        new DataLoader(async (ids: readonly number[]) => {
          await db.query('SELECT 1');
          return ids;
        }).load(1),
    ],
    ['a nested scope', db => db.transaction(async () => db.query('SELECT 1'))],
  ])('fails %s through the shared client at once', async (_what, statement) => {
    const db = createClient();
    const first = lastId + 1;
    let outcome: unknown;

    const scope = db.transaction(async tx => {
      await insert(db, ++lastId);
      await dropConnection(tx);
      outcome = await outcomeOf(statement(db));
    });

    await expect(scope).rejects.toMatchObject(NOT_COMMITTED);
    expect(outcome).toMatchObject(NOT_COMMITTED);
    // The request can go on, and nothing of the transaction was saved, then or later
    await expect(insert(db, ++lastId)).resolves.toMatchObject({ rowCount: 1 });
    expect(await savedSince(first)).toEqual([lastId]);
  });

  it('does not start a nested scope that was waiting for another one', async () => {
    const db = createClient();
    const second = vi.fn(async () => 'started');
    let outcomes: unknown[] = [];

    const scope = db.transaction(async () => {
      outcomes = await Promise.all([
        outcomeOf(db.transaction(tx => dropConnection(tx))),
        outcomeOf(db.transaction(second)),
      ]);
    });

    await expect(scope).rejects.toMatchObject(NOT_COMMITTED);
    expect(outcomes[1]).toMatchObject(NOT_COMMITTED);
    expect(second).not.toHaveBeenCalled();
  });
});
