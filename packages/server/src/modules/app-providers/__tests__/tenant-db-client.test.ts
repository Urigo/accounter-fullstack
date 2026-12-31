import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import type { AuthContext } from '../../../shared/types/auth.js';
import { DBProvider } from '../db.provider.js';
import { TenantAwareDBClient } from '../tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';

describe('TenantAwareDBClient', () => {
  let mockPoolClient: PoolClient;
  let mockPool: Pool;
  let mockDBProvider: DBProvider;
  let mockAuthContext: AuthContext;
  let mockContext: GraphQLModules.GlobalContext;
  let tenantDBClient: TenantAwareDBClient;

  beforeEach(() => {
    // Mock PoolClient
    // A real PoolClient is an EventEmitter; the client attaches an 'error'
    // listener while the connection is checked out.
    mockPoolClient = {
      query: vi.fn(),
      release: vi.fn(),
      on: vi.fn(),
      removeListener: vi.fn(),
    } as unknown as PoolClient;

    // Mock Pool
    mockPool = {
      connect: vi.fn().mockResolvedValue(mockPoolClient),
    } as unknown as Pool;

    // Mock DBProvider
    mockDBProvider = {
      pool: mockPool,
      healthCheck: vi.fn(),
      shutdown: vi.fn(),
      query: vi.fn(),
    } as unknown as DBProvider;

    // Mock AuthContext
    mockAuthContext = {
      authType: 'session',
      token: 'token',
      user: {
        userId: 'user-123',
        roleId: 'admin',
        email: 'test@test.com',
        permissions: [],
        emailVerified: true,
        permissionsVersion: 1,
      },
      tenant: {
        businessId: 'business-456',
        roleId: 'admin',
      },
      activeReadScope: { businessIds: ['business-456'] },
    };

    const authContextProvider = {getAuthContext: () => Promise.resolve(mockAuthContext)} as AuthContextProvider;

    // Request-scoped mode requires live request state (dbCleanupPlugin disposes
    // the client at request end); without it the client auto-releases.
    mockContext = {
      dbRequest: {
        clientsToDispose: [],
        executionInFlight: true,
        disposed: false,
        requestId: 'req',
        operationName: null,
      },
    } as unknown as GraphQLModules.GlobalContext;
    tenantDBClient = new TenantAwareDBClient(mockDBProvider, authContextProvider, mockContext);
  });

  describe('query', () => {
    it('should throw if auth context is missing', async () => {
      tenantDBClient = new TenantAwareDBClient(mockDBProvider, null as any);
      
      await expect(tenantDBClient.query('SELECT 1'))
        .rejects
        .toThrow('Auth context not available. TenantAwareDBClient requires active authentication.');
    });

    it('should open a request-scoped session and keep it open for reads', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.query('SELECT 1');

      // Session flow: BEGIN + RLS, then the query — no COMMIT/release until dispose
      expect(mockPool.connect).toHaveBeenCalled();
      expect(mockPoolClient.query).toHaveBeenCalledWith('BEGIN');
      expect(mockPoolClient.query).toHaveBeenCalledWith(expect.stringContaining("set_config('app.current_business_id', $1, true)"), expect.anything());
      expect(mockPoolClient.query).toHaveBeenCalledWith('SELECT 1', undefined);
      expect(mockPoolClient.query).not.toHaveBeenCalledWith('COMMIT');
      expect(mockPoolClient.release).not.toHaveBeenCalled();

      await tenantDBClient.dispose();

      expect(mockPoolClient.query).toHaveBeenCalledWith('COMMIT');
      expect(mockPoolClient.release).toHaveBeenCalled();
    });

    it.each([
      ['query', 'BEGIN READ ONLY'],
      [null, 'BEGIN READ ONLY'],
      ['mutation', 'BEGIN'],
    ] as const)('opens the session of a caller who may only read, in a %s, with %s', async (operationType, begin) => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      mockAuthContext.readOnly = true;
      mockContext.dbRequest!.operationType = operationType;

      await tenantDBClient.query('SELECT 1');
      await tenantDBClient.transaction(async client => client.query('SELECT 2'));
      await tenantDBClient.query('SELECT 3');

      const begins = vi
        .mocked(mockPoolClient.query)
        .mock.calls.map(([text]) => String(text))
        .filter(text => text.startsWith('BEGIN'));
      expect(new Set(begins)).toEqual(new Set([begin]));
    });

    it('should reuse the open session across sequential read queries', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.query('SELECT 1');
      await tenantDBClient.query('SELECT 2');

      expect(mockPool.connect).toHaveBeenCalledTimes(1);
      const beginCalls = vi.mocked(mockPoolClient.query).mock.calls.filter(call => call[0] === 'BEGIN');
      expect(beginCalls).toHaveLength(1);
    });

    it('should commit a data-modifying query immediately and reopen the session on the next query', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.query('UPDATE accounter_schema.charges SET user_description = $1', ['x']);

      expect(mockPoolClient.query).toHaveBeenCalledWith('COMMIT');

      await tenantDBClient.query('SELECT 1');

      const beginCalls = vi.mocked(mockPoolClient.query).mock.calls.filter(call => call[0] === 'BEGIN');
      expect(beginCalls).toHaveLength(2);
      // The pooled connection itself is reused across sessions
      expect(mockPool.connect).toHaveBeenCalledTimes(1);
    });

    it('should roll back a failed query and recover with a fresh session', async () => {
      const failure = new Error('bad query');
      vi.mocked(mockPoolClient.query).mockImplementation(((text: string) =>
        text === 'SELECT broken'
          ? Promise.reject(failure)
          : Promise.resolve({ rows: [] })) as any);

      await expect(tenantDBClient.query('SELECT broken')).rejects.toThrow(failure);
      expect(mockPoolClient.query).toHaveBeenCalledWith('ROLLBACK');

      await tenantDBClient.query('SELECT 1');

      const beginCalls = vi.mocked(mockPoolClient.query).mock.calls.filter(call => call[0] === 'BEGIN');
      expect(beginCalls).toHaveLength(2);
    });

    it('should commit and release after every query in autoRelease mode', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      tenantDBClient.autoRelease = true;

      await tenantDBClient.query('SELECT 1');

      expect(mockPoolClient.query).toHaveBeenCalledWith('COMMIT');
      expect(mockPoolClient.release).toHaveBeenCalled();
    });

    it('should default to autoRelease when constructed without a GraphQL context', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      const authContextProvider = {
        getAuthContext: () => Promise.resolve(mockAuthContext),
      } as AuthContextProvider;
      const directClient = new TenantAwareDBClient(mockDBProvider, authContextProvider);

      expect(directClient.autoRelease).toBe(true);

      // Nothing calls dispose() outside the request lifecycle — the connection
      // must be committed and released after each query.
      await directClient.query('SELECT 1');

      expect(mockPoolClient.query).toHaveBeenCalledWith('COMMIT');
      expect(mockPoolClient.release).toHaveBeenCalled();
    });

    it('should register for disposal and stay request-scoped when a context is provided', () => {
      expect(tenantDBClient.autoRelease).toBe(false);
      expect(mockContext.dbRequest?.clientsToDispose).toContain(tenantDBClient);
    });

    it('should reuse existing transaction', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.transaction(async () => {
        await tenantDBClient.query('SELECT 1');
      });

      // connect called only once
      expect(mockPool.connect).toHaveBeenCalledTimes(1);
      // BEGIN called once
      expect(mockPoolClient.query).toHaveBeenCalledWith('BEGIN');
      // SELECT called inside transaction
      expect(mockPoolClient.query).toHaveBeenCalledWith('SELECT 1', undefined);
      // outermost transaction scope commits promptly
      expect(mockPoolClient.query).toHaveBeenCalledWith('COMMIT');
    });
  });

  describe('a read-only member', () => {
    const refusal = () =>
      Object.assign(new Error('cannot execute INSERT in a read-only transaction'), {
        code: '25006',
      });
    const refuseInserts = () =>
      vi.mocked(mockPoolClient.query).mockImplementation(((text: string) =>
        text.startsWith('INSERT')
          ? Promise.reject(refusal())
          : Promise.resolve({ rows: [] })) as any);

    beforeEach(() => {
      mockAuthContext.user!.roleId = 'demo_viewer';
    });

    it('gets a READ ONLY transaction, with the tenant variables set in it', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.query('SELECT 1');

      const statements = vi.mocked(mockPoolClient.query).mock.calls.map(call => call[0]);
      expect(statements[0]).toBe('BEGIN READ ONLY');
      expect(statements).not.toContain('BEGIN');
      expect(mockPoolClient.query).toHaveBeenCalledWith(
        expect.stringContaining("set_config('app.current_business_id', $1, true)"),
        expect.anything(),
      );
    });

    it('gets a READ ONLY transaction for a transaction scope too', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.transaction(client => client.query('SELECT 1'));

      const statements = vi.mocked(mockPoolClient.query).mock.calls.map(call => call[0]);
      expect(statements).toContain('BEGIN READ ONLY');
      expect(statements).not.toContain('BEGIN');
    });

    it("is told its role cannot write when Postgres refuses, and reads on afterwards", async () => {
      refuseInserts();

      const error = await tenantDBClient
        .query('INSERT INTO accounter_schema.tags (name) VALUES ($1)', ['x'])
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({
        message:
          'Nothing was saved: your role in this business can read its books and cannot change them',
        extensions: { code: 'READ_ONLY_ROLE' },
        originalError: { code: '25006' },
      });
      expect(mockPoolClient.query).toHaveBeenCalledWith('ROLLBACK');

      await tenantDBClient.query('SELECT 1');
      const begins = vi
        .mocked(mockPoolClient.query)
        .mock.calls.filter(call => call[0] === 'BEGIN READ ONLY');
      expect(begins).toHaveLength(2);
    });

    it('is told the same when the refused write is inside a transaction scope', async () => {
      refuseInserts();

      await expect(
        tenantDBClient.transaction(client =>
          client.query('INSERT INTO accounter_schema.tags (name) VALUES ($1)', ['x']),
        ),
      ).rejects.toMatchObject({ extensions: { code: 'READ_ONLY_ROLE' } });
      expect(mockPoolClient.query).toHaveBeenCalledWith('ROLLBACK');
    });

    it('leaves the transaction of every other member as it was', async () => {
      mockAuthContext.user!.roleId = 'accountant';
      refuseInserts();

      // The same refusal from Postgres (a standby, say) is not this rule's and stays as it is.
      const error = await tenantDBClient
        .query('INSERT INTO accounter_schema.tags (name) VALUES ($1)', ['x'])
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: '25006' });
      expect((error as { extensions?: unknown }).extensions).toBeUndefined();
      const statements = vi.mocked(mockPoolClient.query).mock.calls.map(call => call[0]);
      expect(statements).toContain('BEGIN');
      expect(statements).not.toContain('BEGIN READ ONLY');
    });
  });

  describe('transaction', () => {
    it('should throw if auth context is missing', async () => {
        tenantDBClient = new TenantAwareDBClient(mockDBProvider, null as any);
        
        await expect(tenantDBClient.transaction(async () => {}))
          .rejects
          .toThrow('Auth context not available. TenantAwareDBClient requires active authentication.');
      });

    it('should handle nested transactions with savepoints', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.transaction(async () => {
        await tenantDBClient.transaction(async () => {
          await tenantDBClient.query('SELECT 1');
        });
      });

      expect(mockPoolClient.query).toHaveBeenCalledWith('SAVEPOINT sp_2');
      expect(mockPoolClient.query).toHaveBeenCalledWith('RELEASE SAVEPOINT sp_2');
    });

    it('should fallback nested transaction on error', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      const error = new Error('nested error');

      await expect(tenantDBClient.transaction(async () => {
        await tenantDBClient.transaction(async () => {
          throw error;
        });
      })).rejects.toThrow(error);

      expect(mockPoolClient.query).toHaveBeenCalledWith('ROLLBACK TO SAVEPOINT sp_2');
    });

    it('should rollback top-level transaction on error', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      const error = new Error('top error');

      await expect(tenantDBClient.transaction(async () => {
        throw error;
      })).rejects.toThrow(error);

      expect(mockPoolClient.query).toHaveBeenCalledWith('ROLLBACK');
      // The pooled connection is retained for the rest of the request
      expect(mockPoolClient.release).not.toHaveBeenCalled();
    });

    it('rejects when Postgres answers the commit with a rollback', async () => {
      // What Postgres does when an earlier statement failed the transaction and the caller
      // swallowed that error: COMMIT succeeds as a command and saves nothing.
      vi.mocked(mockPoolClient.query).mockImplementation((async (text: string) =>
        text === 'COMMIT' ? { rows: [], command: 'ROLLBACK' } : { rows: [] }) as any);

      await expect(tenantDBClient.transaction(async () => 'saved')).rejects.toMatchObject({
        message: 'The transaction could not be committed; nothing was saved.',
        extensions: { code: 'TRANSACTION_NOT_COMMITTED' },
      });
    });

    it('reports an unknown outcome when the connection fails while the commit is in flight', async () => {
      // Postgres may have applied the COMMIT and lost the connection before its reply arrived
      vi.mocked(mockPoolClient.query).mockImplementation((async (text: string) => {
        if (text === 'COMMIT') {
          throw new Error('Connection terminated unexpectedly');
        }
        return { rows: [] };
      }) as any);

      await expect(tenantDBClient.transaction(async () => 'saved')).rejects.toMatchObject({
        message:
          'The connection to the database was lost while the transaction was being committed, so it may or may not have been saved.',
        extensions: { code: 'TRANSACTION_OUTCOME_UNKNOWN' },
      });
      // The connection's state is unknown after a failed commit, so it is not reused
      expect(mockPoolClient.release).toHaveBeenCalledWith(true);
    });

    it.each([
      [
        'Postgres rejects it (a deferred constraint)',
        Object.assign(new Error('insert or update violates foreign key constraint'), {
          code: '23503',
          severity: 'ERROR',
        }),
      ],
      [
        'pg never sends it, on a connection it knows is broken',
        new Error('Client has encountered a connection error and is not queryable'),
      ],
    ])('reports nothing saved when the commit fails because %s', async (_why, error) => {
      vi.mocked(mockPoolClient.query).mockImplementation((async (text: string) => {
        if (text === 'COMMIT') {
          throw error;
        }
        return { rows: [] };
      }) as any);

      await expect(tenantDBClient.transaction(async () => 'saved')).rejects.toMatchObject({
        extensions: { code: 'TRANSACTION_NOT_COMMITTED' },
      });
    });

    it('rejects when the connection was lost while the callback ran, without a commit', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [], command: 'COMMIT' } as any);

      await expect(
        tenantDBClient.transaction(async () => {
          // What pg does when a checked-out connection drops: it emits 'error' on the client.
          const onError = vi
            .mocked(mockPoolClient.on)
            .mock.calls.find(([event]) => event === 'error')?.[1] as (error: Error) => void;
          onError(new Error('connection terminated'));
          return 'saved';
        }),
      ).rejects.toMatchObject({
        message: 'The transaction could not be committed; nothing was saved.',
        extensions: { code: 'TRANSACTION_NOT_COMMITTED' },
      });
      expect(mockPoolClient.query).not.toHaveBeenCalledWith('COMMIT');
    });

    describe('work that outlives its transaction', () => {
      /** Starts `work` inside a transaction scope and lets it run only once `release` is called. */
      const startInside = (work: () => Promise<unknown>) => {
        let release!: () => void;
        const gate = new Promise<void>(resolve => {
          release = resolve;
        });
        const orphan = (async () => {
          await gate;
          return work();
        })();
        orphan.catch(() => undefined);
        return { orphan, release };
      };

      beforeEach(() => {
        vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [], command: 'COMMIT' } as any);
      });

      it('is refused a write once the transaction has ended', async () => {
        let started!: ReturnType<typeof startInside>;
        await tenantDBClient.transaction(async () => {
          started = startInside(() => tenantDBClient.query('UPDATE charges SET a = 1'));
        });
        started.release();

        await expect(started.orphan).rejects.toMatchObject({
          extensions: { code: 'TRANSACTION_ENDED' },
        });
        expect(mockPoolClient.query).not.toHaveBeenCalledWith('UPDATE charges SET a = 1', undefined);
      });

      it('is refused a transaction of its own once the transaction has ended', async () => {
        const fn = vi.fn(async () => 'late');
        let started!: ReturnType<typeof startInside>;
        await tenantDBClient.transaction(async () => {
          started = startInside(() => tenantDBClient.transaction(fn));
        });
        started.release();

        await expect(started.orphan).rejects.toMatchObject({
          extensions: { code: 'TRANSACTION_ENDED' },
        });
        expect(fn).not.toHaveBeenCalled();
      });

      it('is refused after a rollback too', async () => {
        let started!: ReturnType<typeof startInside>;
        await expect(
          tenantDBClient.transaction(async () => {
            started = startInside(() => tenantDBClient.query('DELETE FROM charges'));
            throw new Error('rolled back');
          }),
        ).rejects.toThrow('rolled back');
        started.release();

        await expect(started.orphan).rejects.toMatchObject({
          extensions: { code: 'TRANSACTION_ENDED' },
        });
      });

      it('may still read', async () => {
        let started!: ReturnType<typeof startInside>;
        await tenantDBClient.transaction(async () => {
          started = startInside(() => tenantDBClient.query('SELECT 1'));
        });
        started.release();

        await expect(started.orphan).resolves.toMatchObject({ rows: [] });
      });

      it('reads as the rest of the request does', async () => {
        let started!: ReturnType<typeof startInside>;
        await tenantDBClient.transaction(async () => {
          started = startInside(() => tenantDBClient.query('SELECT 1'));
        });
        vi.mocked(mockPoolClient.query).mockClear();
        started.release();
        await started.orphan;

        // On a session, which carries the tenant's variables
        expect(vi.mocked(mockPoolClient.query).mock.calls.map(call => call[0])).toEqual([
          'BEGIN',
          expect.stringContaining('set_config'),
          'SELECT 1',
        ]);
      });

      it('reads in the transaction that is open by then, if there is one', async () => {
        let started!: ReturnType<typeof startInside>;
        await tenantDBClient.transaction(async () => {
          started = startInside(() => tenantDBClient.query('SELECT 1'));
        });

        // The second one waits for the read, so the read must not wait for the second one
        await tenantDBClient.transaction(async () => {
          started.release();
          await expect(started.orphan).resolves.toMatchObject({ rows: [] });
        });
      });

      it('may still write when it left a nested scope and the outer transaction is open', async () => {
        await tenantDBClient.transaction(async () => {
          let started!: ReturnType<typeof startInside>;
          await tenantDBClient.transaction(async () => {
            started = startInside(() => tenantDBClient.query('UPDATE charges SET a = 1'));
          });
          started.release();

          await expect(started.orphan).resolves.toMatchObject({ rows: [] });
        });
        expect(mockPoolClient.query).toHaveBeenCalledWith('UPDATE charges SET a = 1', undefined);
      });

      it('does not carry over to the next transaction of the same client', async () => {
        await tenantDBClient.transaction(async () => 'first');

        await expect(
          tenantDBClient.transaction(async () => {
            await tenantDBClient.query('UPDATE charges SET a = 2');
            return 'second';
          }),
        ).resolves.toBe('second');
      });
    });

    it('resolves with the callback result when the commit succeeds', async () => {
      vi.mocked(mockPoolClient.query).mockImplementation((async (text: string) =>
        text === 'COMMIT' ? { rows: [], command: 'COMMIT' } : { rows: [] }) as any);

      await expect(tenantDBClient.transaction(async () => 'saved')).resolves.toBe('saved');
    });

    describe('scopes opened side by side', () => {
      /** Statements in the order the connection received them, session bookkeeping left out */
      const statements = () =>
        vi
          .mocked(mockPoolClient.query)
          .mock.calls.map(call => String(call[0]))
          .filter(text => text !== 'BEGIN' && text !== 'COMMIT' && !text.includes('set_config'));

      beforeEach(() => {
        // Every statement takes a turn of the event loop, so overlapping work would interleave
        vi.mocked(mockPoolClient.query).mockImplementation((async () => {
          await new Promise(resolve => setImmediate(resolve));
          return { rows: [] };
        }) as any);
      });

      it('run one after the other, so their savepoints do not interleave', async () => {
        await tenantDBClient.transaction(async () => {
          await Promise.all([
            tenantDBClient.transaction(async () => {
              await tenantDBClient.query('INSERT INTO a VALUES (1)');
              await tenantDBClient.query('INSERT INTO a VALUES (2)');
            }),
            tenantDBClient.transaction(async () => {
              await tenantDBClient.query('INSERT INTO b VALUES (1)');
            }),
          ]);
        });

        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'INSERT INTO a VALUES (1)',
          'INSERT INTO a VALUES (2)',
          'RELEASE SAVEPOINT sp_2',
          'SAVEPOINT sp_2',
          'INSERT INTO b VALUES (1)',
          'RELEASE SAVEPOINT sp_2',
        ]);
      });

      it('keep a failed scope from undoing the scope beside it', async () => {
        const failure = new Error('second scope failed');

        await tenantDBClient.transaction(async () => {
          const [first, second] = await Promise.allSettled([
            tenantDBClient.transaction(async () => {
              await tenantDBClient.query('INSERT INTO a VALUES (1)');
            }),
            tenantDBClient.transaction(async () => {
              await tenantDBClient.query('INSERT INTO b VALUES (1)');
              throw failure;
            }),
          ]);
          expect(first.status).toBe('fulfilled');
          expect(second).toEqual({ status: 'rejected', reason: failure });
        });

        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'INSERT INTO a VALUES (1)',
          'RELEASE SAVEPOINT sp_2',
          'SAVEPOINT sp_2',
          'INSERT INTO b VALUES (1)',
          'ROLLBACK TO SAVEPOINT sp_2',
        ]);
      });

      it('make a write beside a nested scope wait until that scope has closed', async () => {
        await tenantDBClient.transaction(async () => {
          await Promise.all([
            tenantDBClient.transaction(async () => {
              await tenantDBClient.query('INSERT INTO a VALUES (1)');
            }),
            tenantDBClient.query('INSERT INTO outer_table VALUES (1)'),
          ]);
        });

        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'INSERT INTO a VALUES (1)',
          'RELEASE SAVEPOINT sp_2',
          'INSERT INTO outer_table VALUES (1)',
        ]);
      });

      it('do not hold back a read', async () => {
        await tenantDBClient.transaction(async () => {
          await Promise.all([
            tenantDBClient.transaction(async () => {
              await tenantDBClient.query('INSERT INTO a VALUES (1)');
            }),
            tenantDBClient.query('SELECT 1'),
          ]);
        });

        const order = statements();
        expect(order.indexOf('SELECT 1')).toBeLessThan(order.indexOf('RELEASE SAVEPOINT sp_2'));
      });

      it('let a scope nested two levels deep run inside its parent', async () => {
        await tenantDBClient.transaction(async () => {
          await tenantDBClient.transaction(async () => {
            await tenantDBClient.transaction(async () => {
              await tenantDBClient.query('INSERT INTO a VALUES (1)');
            });
          });
        });

        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'SAVEPOINT sp_3',
          'INSERT INTO a VALUES (1)',
          'RELEASE SAVEPOINT sp_3',
          'RELEASE SAVEPOINT sp_2',
        ]);
      });
    });

    describe('scopes still open when the scope around them ends', () => {
      /** Statements in the order the connection received them, without the session's set-up */
      const statements = () =>
        vi
          .mocked(mockPoolClient.query)
          .mock.calls.map(call => String(call[0]))
          .filter(text => text !== 'BEGIN' && !text.includes('set_config'));

      const failure = new Error('the scope around it failed');
      const ENDED = { extensions: { code: 'TRANSACTION_ENDED' } };

      /** A point the test decides when to pass. */
      const gate = () => {
        let open!: () => void;
        const passed = new Promise<void>(resolve => {
          open = resolve;
        });
        return { open, passed };
      };

      /** Starts a scope whose callback writes, waits at the gate, and writes again. */
      const startScope = (
        client: TenantAwareDBClient,
        table: string,
        { passed }: { passed: Promise<void> },
      ) => {
        const written = gate();
        const scope = client.transaction(async connection => {
          await connection.query(`INSERT INTO ${table} VALUES (1)`);
          written.open();
          await passed;
          await connection.query(`INSERT INTO ${table} VALUES (2)`);
        });
        scope.catch(() => undefined);
        return { scope, written: written.passed };
      };

      beforeEach(() => {
        // Every statement takes a turn of the event loop, so overlapping work would interleave
        vi.mocked(mockPoolClient.query).mockImplementation((async (text: string) => {
          await new Promise(resolve => setImmediate(resolve));
          return { rows: [], command: text };
        }) as any);
      });

      it('go down with a transaction that is rolled back', async () => {
        const later = gate();
        let nested!: ReturnType<typeof startScope>;
        await expect(
          tenantDBClient.transaction(async () => {
            nested = startScope(tenantDBClient, 'a', later);
            await nested.written;
            throw failure;
          }),
        ).rejects.toThrow(failure);

        later.open();
        await expect(nested.scope).rejects.toMatchObject(ENDED);
        expect(statements()).toEqual(['SAVEPOINT sp_2', 'INSERT INTO a VALUES (1)', 'ROLLBACK']);
      });

      it('do not start when their turn comes after the end', async () => {
        const later = gate();
        const waiting = vi.fn(async () => 'late');
        let nested!: ReturnType<typeof startScope>;
        let queued!: Promise<unknown>;
        let write!: Promise<unknown>;
        await expect(
          tenantDBClient.transaction(async () => {
            nested = startScope(tenantDBClient, 'a', later);
            queued = tenantDBClient.transaction(waiting);
            write = tenantDBClient.query('INSERT INTO b VALUES (1)');
            queued.catch(() => undefined);
            write.catch(() => undefined);
            await nested.written;
            throw failure;
          }),
        ).rejects.toThrow(failure);

        later.open();
        await expect(queued).rejects.toMatchObject(ENDED);
        await expect(write).rejects.toMatchObject(ENDED);
        expect(waiting).not.toHaveBeenCalled();
        expect(statements()).toEqual(['SAVEPOINT sp_2', 'INSERT INTO a VALUES (1)', 'ROLLBACK']);
      });

      it('do not run their callback when the end comes while they open', async () => {
        const opening = gate();
        vi.mocked(mockPoolClient.query).mockImplementation((async (text: string) => {
          if (text.startsWith('SAVEPOINT')) {
            opening.open();
          }
          await new Promise(resolve => setImmediate(resolve));
          return { rows: [], command: text };
        }) as any);
        const callback = vi.fn(async () => 'late');
        let nested!: Promise<unknown>;
        await expect(
          tenantDBClient.transaction(async () => {
            nested = tenantDBClient.transaction(callback);
            nested.catch(() => undefined);
            await opening.passed;
            throw failure;
          }),
        ).rejects.toThrow(failure);

        await expect(nested).rejects.toMatchObject(ENDED);
        expect(callback).not.toHaveBeenCalled();
        expect(statements()).toEqual(['SAVEPOINT sp_2', 'ROLLBACK']);
      });

      it('go down with a nested scope that is rolled back, and the rest is still saved', async () => {
        const later = gate();
        let inner!: ReturnType<typeof startScope>;
        await tenantDBClient.transaction(async () => {
          await expect(
            tenantDBClient.transaction(async () => {
              inner = startScope(tenantDBClient, 'a', later);
              await inner.written;
              throw failure;
            }),
          ).rejects.toThrow(failure);

          later.open();
          await expect(inner.scope).rejects.toMatchObject(ENDED);
          await tenantDBClient.transaction(async () => {
            await tenantDBClient.query('INSERT INTO b VALUES (1)');
          });
        });

        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'SAVEPOINT sp_3',
          'INSERT INTO a VALUES (1)',
          'ROLLBACK TO SAVEPOINT sp_2',
          'SAVEPOINT sp_2',
          'INSERT INTO b VALUES (1)',
          'RELEASE SAVEPOINT sp_2',
          'COMMIT',
        ]);
      });

      it('are waited for when the scope around them succeeds', async () => {
        const left: Array<Promise<unknown>> = [];
        /** Starts a scope, and returns while it is still under way. */
        const leaveOpen = async (table: string) => {
          const later = gate();
          const { scope, written } = startScope(tenantDBClient, table, later);
          left.push(scope);
          await written;
          setImmediate(later.open);
        };

        await tenantDBClient.transaction(async () => {
          await tenantDBClient.transaction(() => leaveOpen('a'));
          await leaveOpen('b');
        });

        await Promise.all(left);
        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'SAVEPOINT sp_3',
          'INSERT INTO a VALUES (1)',
          'INSERT INTO a VALUES (2)',
          'RELEASE SAVEPOINT sp_3',
          'RELEASE SAVEPOINT sp_2',
          'SAVEPOINT sp_2',
          'INSERT INTO b VALUES (1)',
          'INSERT INTO b VALUES (2)',
          'RELEASE SAVEPOINT sp_2',
          'COMMIT',
        ]);
      });

      it('hand what they left running over to the scope around them', async () => {
        const later = gate();
        let left!: Promise<unknown>;
        let write!: Promise<unknown>;
        await tenantDBClient.transaction(async () => {
          await tenantDBClient.transaction(async () => {
            left = later.passed.then(() => {
              write = tenantDBClient.query('INSERT INTO a VALUES (1)');
            });
          });
          await expect(
            tenantDBClient.transaction(async () => {
              await tenantDBClient.query('INSERT INTO b VALUES (1)');
              later.open();
              await left;
              throw failure;
            }),
          ).rejects.toThrow(failure);
        });

        await write;
        // Issued while the second scope was open, and not undone with it
        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'RELEASE SAVEPOINT sp_2',
          'SAVEPOINT sp_2',
          'INSERT INTO b VALUES (1)',
          'ROLLBACK TO SAVEPOINT sp_2',
          'INSERT INTO a VALUES (1)',
          'COMMIT',
        ]);
      });

      it('hand over what was waiting for its turn when they closed', async () => {
        const [first, second] = [gate(), gate()];
        const left: Array<ReturnType<typeof startScope>> = [];
        await tenantDBClient.transaction(async () => {
          await tenantDBClient.transaction(async () => {
            left.push(startScope(tenantDBClient, 'a', first));
            await left[0].written;
            // Runs once this scope has returned, while it waits for the one it left open
            setImmediate(() => {
              left.push(startScope(tenantDBClient, 'b', second));
              first.open();
            });
          });
          await left[1].written;
          setImmediate(second.open);
        });

        await Promise.all(left.map(({ scope }) => scope));
        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'SAVEPOINT sp_3',
          'INSERT INTO a VALUES (1)',
          'INSERT INTO a VALUES (2)',
          'RELEASE SAVEPOINT sp_3',
          'RELEASE SAVEPOINT sp_2',
          'SAVEPOINT sp_3',
          'INSERT INTO b VALUES (1)',
          'INSERT INTO b VALUES (2)',
          'RELEASE SAVEPOINT sp_3',
          'COMMIT',
        ]);
      });

      it('hand what they left running over to the nearest scope that is still open', async () => {
        const [closed, later] = [gate(), gate()];
        let left!: Promise<ReturnType<typeof startScope>>;
        await tenantDBClient.transaction(async () => {
          await tenantDBClient.transaction(async () => {
            await tenantDBClient.transaction(async () => {
              left = closed.passed.then(() => startScope(tenantDBClient, 'a', later));
            });
          });
          closed.open();
          const { written } = await left;
          await written;
          setImmediate(later.open);
        });

        await (await left).scope;
        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'SAVEPOINT sp_3',
          'RELEASE SAVEPOINT sp_3',
          'RELEASE SAVEPOINT sp_2',
          'SAVEPOINT sp_4',
          'INSERT INTO a VALUES (1)',
          'INSERT INTO a VALUES (2)',
          'RELEASE SAVEPOINT sp_4',
          'COMMIT',
        ]);
      });

      it('leave the next transaction, and its connection, alone', async () => {
        // Outside a request the connection goes back to the pool after every transaction
        const client = new TenantAwareDBClient(mockDBProvider, {
          getAuthContext: () => Promise.resolve(mockAuthContext),
        } as AuthContextProvider);
        const later = gate();
        let nested!: ReturnType<typeof startScope>;
        await expect(
          client.transaction(async () => {
            nested = startScope(client, 'a', later);
            await nested.written;
            throw failure;
          }),
        ).rejects.toThrow(failure);
        expect(mockPoolClient.release).toHaveBeenCalledTimes(1);

        await client.transaction(async connection => {
          await connection.query('INSERT INTO b VALUES (1)');
          later.open();
          await expect(nested.scope).rejects.toMatchObject(ENDED);
          expect(mockPoolClient.release).toHaveBeenCalledTimes(1);
        });

        expect(mockPoolClient.release).toHaveBeenCalledTimes(2);
        expect(statements()).toEqual([
          'SAVEPOINT sp_2',
          'INSERT INTO a VALUES (1)',
          'ROLLBACK',
          'INSERT INTO b VALUES (1)',
          'COMMIT',
        ]);
      });

      it('get nothing more out of the connection they were handed', async () => {
        let kept!: PoolClient;
        await tenantDBClient.transaction(async connection => {
          kept = connection;
        });

        await expect(kept.query('SELECT 1')).rejects.toMatchObject(ENDED);
        expect(statements()).toEqual(['COMMIT']);
      });
    });
  });

  describe('dispose', () => {
    it('should commit the open session and release the client', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      await tenantDBClient.query('SELECT 1');

      await tenantDBClient.dispose();

      expect(mockPoolClient.query).toHaveBeenCalledWith('COMMIT');
      expect(mockPoolClient.release).toHaveBeenCalled();
      expect((tenantDBClient as any).activeClient).toBeNull();
    });

    it('should wait for ongoing transaction to complete before disposing', async () => {
      // Start a transaction first to initialize activeClient
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      
      let transactionFinished = false;
      void tenantDBClient.transaction(async () => {
          await new Promise(resolve => setTimeout(resolve, 50));
          transactionFinished = true;
      });

      // Ensure transaction started (mutex acquired)
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Call dispose. This should await the mutex (wait for transaction)
      await tenantDBClient.dispose();

      expect(transactionFinished).toBe(true);
      expect(mockPoolClient.query).toHaveBeenCalledWith('COMMIT'); // completed naturally
      expect(mockPoolClient.release).toHaveBeenCalled();
      
      // Verify subsequent calls fail
      await expect(tenantDBClient.query('SELECT 1')).rejects.toThrow('TenantAwareDBClient is already disposed');
    });

    it('should be idempotent', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      await tenantDBClient.query('SELECT 1');

      await tenantDBClient.dispose();
      await tenantDBClient.dispose();

      expect(mockPoolClient.release).toHaveBeenCalledTimes(1);
    });

    it('should destroy the client if the final commit fails', async () => {
      const commitError = new Error('Commit failed');
      vi.mocked(mockPoolClient.query).mockImplementation(((text: string) =>
        text === 'COMMIT' ? Promise.reject(commitError) : Promise.resolve({ rows: [] })) as any);
      await tenantDBClient.query('SELECT 1');

      await tenantDBClient.dispose();

      // The connection state is unknown after a failed COMMIT — destroy it
      expect(mockPoolClient.release).toHaveBeenCalledWith(true);
      expect((tenantDBClient as any).activeClient).toBeNull();
    });

    it('should return early on timeout if mutex is held (avoid race condition)', async () => {
      // Use fake timers to fast-forward the 5s timeout
      vi.useFakeTimers();

      // Mock active client
      (tenantDBClient as any).activeClient = mockPoolClient;
      
      // Acquire mutex manually to simulate stuck transaction
      // We need access to the mutex which is private.
      // Casting to any allows access for testing.
      const release = await (tenantDBClient as any).mutex.acquire();
      
      const disposePromise = tenantDBClient.dispose();

      // Advance timers by 5000ms + buffer (must handle async promise resolution)
      await vi.advanceTimersByTimeAsync(6000);

      await disposePromise;

      // Assertions (before releasing the mutex — cleanup is deferred until the
      // in-flight operation frees it, so releasing first would race them)
      // 1. Client should NOT be released yet to avoid destroying an
      //    actively-used connection (prevents race condition)
      expect(mockPoolClient.release).not.toHaveBeenCalled();
      // 2. activeClient should still be set (cleanup deferred until mutex frees)
      expect((tenantDBClient as any).activeClient).toBe(mockPoolClient);
      // 3. isDisposed SHOULD be true to prevent further usage of this instance
      expect((tenantDBClient as any).isDisposed).toBe(true);

      // The operation in flight ends and frees the mutex: the deferred cleanup has its turn
      release();
      await vi.advanceTimersByTimeAsync(0);
      expect(mockPoolClient.release).toHaveBeenCalledTimes(1);
      expect((tenantDBClient as any).activeClient).toBeNull();
      vi.useRealTimers();
    });
  });

  describe('RLS variables', () => {
    it('should set correct RLS variables', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.query('SELECT 1');

      const expectedVars = [
        'business-456',
        'user-123',
        'session',
        '{"business-456"}',
      ];

      // Find the call that sets variables
      const setCall = vi.mocked(mockPoolClient.query).mock.calls.find((call: any[]) =>
        call[0].includes("set_config('app.current_business_id', $1, true)")
      );

      expect(setCall).toBeDefined();
      expect(setCall![1]).toEqual(expectedVars);
    });

    it('should throw if businessId is missing in auth context and no single-scoped business', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      // No tenant.businessId and no activeReadScope → no write target can be derived
      (tenantDBClient as any).authContext = { ...mockAuthContext, tenant: {}, activeReadScope: undefined };
      (tenantDBClient as any).authContextInitialized = true;

      await expect(tenantDBClient.query('SELECT 1')).rejects.toThrow('Missing businessId in AuthContext');
    });

    it('should use the single scoped business as write target when tenant.businessId is absent', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      // tenant.businessId missing but activeReadScope has exactly one business
      (tenantDBClient as any).authContext = {
        ...mockAuthContext,
        tenant: {},
        activeReadScope: { businessIds: ['business-456'] },
      };
      (tenantDBClient as any).authContextInitialized = true;

      await tenantDBClient.query('SELECT 1');

      const setCall = vi.mocked(mockPoolClient.query).mock.calls.find((call: any[]) =>
        call[0].includes("set_config('app.current_business_id', $1, true)"),
      );
      expect(setCall).toBeDefined();
      expect(setCall![1][0]).toBe('business-456');
    });

    it('sets the write target and the read-scope array session variables', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);

      await tenantDBClient.query('SELECT 1');

      const setCall = vi.mocked(mockPoolClient.query).mock.calls.find((call: any[]) =>
        call[0].includes('set_config('),
      );

      expect(setCall).toBeDefined();
      const sql = setCall![0] as string;
      expect(sql).toContain("set_config('app.current_business_id', $1, true)");
      expect(sql).toContain("set_config('app.current_user_id', $2, true)");
      expect(sql).toContain("set_config('app.auth_type', $3, true)");
      expect(sql).toContain("set_config('app.current_business_scope', $4, true)");
      expect(setCall![1]).toHaveLength(4);
    });

    it('serializes a multi-business read scope as a Postgres array literal', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      (tenantDBClient as any).authContext = {
        ...mockAuthContext,
        activeReadScope: { businessIds: ['business-456', 'business-789'] },
      };
      (tenantDBClient as any).authContextInitialized = true;

      await tenantDBClient.query('SELECT 1');

      const setCall = vi.mocked(mockPoolClient.query).mock.calls.find((call: any[]) =>
        call[0].includes("set_config('app.current_business_scope', $4, true)"),
      );
      expect(setCall).toBeDefined();
      expect(setCall![1][3]).toBe('{"business-456","business-789"}');
    });

    it('passes an empty read scope when none is resolved (DB falls back to single business)', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      (tenantDBClient as any).authContext = {
        ...mockAuthContext,
        activeReadScope: undefined,
      };
      (tenantDBClient as any).authContextInitialized = true;

      await tenantDBClient.query('SELECT 1');

      const setCall = vi.mocked(mockPoolClient.query).mock.calls.find((call: any[]) =>
        call[0].includes("set_config('app.current_business_scope', $4, true)"),
      );
      expect(setCall).toBeDefined();
      expect(setCall![1][3]).toBe('');
    });

    it('uses single scoped business as write target, overriding primary tenant', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      // Primary is 'business-456', but X-Business-Scope narrows to 'business-789'
      (tenantDBClient as any).authContext = {
        ...mockAuthContext,
        tenant: { businessId: 'business-456', roleId: 'admin' },
        activeReadScope: { businessIds: ['business-789'] },
      };
      (tenantDBClient as any).authContextInitialized = true;

      await tenantDBClient.query('SELECT 1');

      const setCall = vi.mocked(mockPoolClient.query).mock.calls.find((call: any[]) =>
        call[0].includes("set_config('app.current_business_id', $1, true)"),
      );
      expect(setCall).toBeDefined();
      // write target should be the single scoped business, not the primary
      expect(setCall![1][0]).toBe('business-789');
    });

    it('falls back to primary tenant when multi-scope includes primary', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      (tenantDBClient as any).authContext = {
        ...mockAuthContext,
        tenant: { businessId: 'business-456', roleId: 'admin' },
        activeReadScope: { businessIds: ['business-456', 'business-789'] },
      };
      (tenantDBClient as any).authContextInitialized = true;

      await tenantDBClient.query('SELECT 1');

      const setCall = vi.mocked(mockPoolClient.query).mock.calls.find((call: any[]) =>
        call[0].includes("set_config('app.current_business_id', $1, true)"),
      );
      expect(setCall).toBeDefined();
      expect(setCall![1][0]).toBe('business-456');
    });

    it('uses first scoped business as write target when multi-scope excludes primary', async () => {
      vi.mocked(mockPoolClient.query).mockResolvedValue({ rows: [] } as any);
      // Primary is 'business-456' but active scope is ['business-789', 'business-abc']
      // — primary is not in scope, so writing to it would violate RLS WITH CHECK.
      (tenantDBClient as any).authContext = {
        ...mockAuthContext,
        tenant: { businessId: 'business-456', roleId: 'admin' },
        activeReadScope: { businessIds: ['business-789', 'business-abc'] },
      };
      (tenantDBClient as any).authContextInitialized = true;

      await tenantDBClient.query('SELECT 1');

      const setCall = vi.mocked(mockPoolClient.query).mock.calls.find((call: any[]) =>
        call[0].includes("set_config('app.current_business_id', $1, true)"),
      );
      expect(setCall).toBeDefined();
      expect(setCall![1][0]).toBe('business-789');
    });
  });
});

