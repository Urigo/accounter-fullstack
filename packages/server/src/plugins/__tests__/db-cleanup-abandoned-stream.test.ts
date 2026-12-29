import { EventEmitter } from 'node:events';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createSchema, createYoga } from 'graphql-yoga';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeferStream } from '@graphql-yoga/plugin-defer-stream';
import type { DBProvider } from '../../modules/app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../modules/app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../modules/auth/providers/auth-context.provider.js';
import {
  RequestAbandonedError,
  silenceAbandonedRequests,
} from '../../observability/abandoned-request.js';
import { errorSimplifier } from '../../shared/errors.js';
import type { AccounterContext } from '../../shared/types/index.js';
import { dbCleanupPlugin } from '../db-cleanup-plugin.js';

class FakePoolClient extends EventEmitter {
  query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
  release = vi.fn();
}

/**
 * A page left while it loads, over a real socket: the first part of a `@defer` response has been
 * sent, and two deferred parts are running when the caller hangs up. The stream is closed as soon as
 * one of them settles. Nothing can stop the other, which is between two reads, so it goes on to its
 * next statement on a client that is closed by then.
 */
describe('a deferred resolver that goes on after its caller has left', () => {
  beforeEach(() => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function leaveMidStream(lateStatement: string) {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const restoreConsole = silenceAbandonedRequests();
    const poolClient = new FakePoolClient();
    const betweenReads = Promise.withResolvers<void>();
    const connectionReleased = Promise.withResolvers<void>();
    const lateFailure = Promise.withResolvers<unknown>();
    poolClient.release.mockImplementation(() => connectionReleased.resolve());

    const yoga = createYoga({
      schema: createSchema<AccounterContext>({
        typeDefs: /* GraphQL */ `
          type Query {
            hello: String
            quick: String
            slow: String
          }
        `,
        resolvers: {
          Query: {
            hello: () => 'world',
            // The stream is closed once a part that was already on its way settles.
            quick: async (_parent, _args, context) => {
              const { signal } = context.request;
              await new Promise<void>(resolve => {
                signal.addEventListener('abort', () => resolve(), { once: true });
              });
              return 'soon';
            },
            slow: async (_parent, _args, context) => {
              const db = new TenantAwareDBClient(
                { pool: { connect: () => Promise.resolve(poolClient) } } as unknown as DBProvider,
                {
                  getAuthContext: () =>
                    Promise.resolve({
                      authType: 'session',
                      user: { userId: 'user-1' },
                      tenant: { businessId: 'business-1' },
                    }),
                } as unknown as AuthContextProvider,
                context as unknown as GraphQLModules.GlobalContext,
              );
              await db.query('SELECT 1');
              betweenReads.resolve();
              await connectionReleased.promise;
              await new Promise(resolve => setImmediate(resolve));
              try {
                await db.query(lateStatement);
                lateFailure.resolve(null);
                return 'later';
              } catch (error) {
                const simplified = errorSimplifier('Error fetching the slow field', error);
                lateFailure.resolve(error);
                throw simplified;
              }
            },
          },
        },
      }),
      logging: false,
      plugins: [dbCleanupPlugin(), useDeferStream()],
    });

    const server = createServer(yoga);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const client = httpRequest({
        host: '127.0.0.1',
        port: (server.address() as AddressInfo).port,
        path: '/graphql',
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'multipart/mixed' },
      });
      client.on('error', () => {}); // the hang-up below
      const firstPart = new Promise<void>(resolve => {
        client.on('response', response => {
          response.on('error', () => {});
          response.once('data', () => resolve());
        });
      });
      client.end(JSON.stringify({ query: 'query LeftPage { hello ... @defer { quick } ... @defer { slow } }' }));
      await Promise.all([firstPart, betweenReads.promise]);
      client.destroy();

      const error = await lateFailure.promise;
      const lines = vi
        .mocked(process.stdout.write)
        .mock.calls.map(([line]) => String(line))
        .filter(line => line.startsWith('{'))
        .map(line => JSON.parse(line) as Record<string, unknown>);
      return { error, consoleError, poolClient, lines };
    } finally {
      restoreConsole();
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }

  it('stops a late read without logging an error, and says so once', async () => {
    const { error, consoleError, poolClient, lines } = await leaveMidStream('SELECT 2');

    expect(error).toBeInstanceOf(RequestAbandonedError);
    expect(poolClient.release).toHaveBeenCalledTimes(1);
    expect(consoleError).not.toHaveBeenCalled();
    expect(lines.filter(line => line['msg'] === 'db-read-after-caller-left')).toEqual([
      expect.objectContaining({ level: 'info', operationName: 'LeftPage', query: 'SELECT 2' }),
    ]);
  });

  it('still reports a late write as an error: that work is lost', async () => {
    const { error, consoleError, lines } = await leaveMidStream('UPDATE charges SET a = 1');

    expect(error).not.toBeInstanceOf(RequestAbandonedError);
    expect(String(error)).toContain('already disposed');
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(lines.filter(line => line['msg'] === 'db-read-after-caller-left')).toEqual([]);
  });
});
