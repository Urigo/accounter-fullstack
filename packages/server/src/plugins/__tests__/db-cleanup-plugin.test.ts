import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { parse } from 'graphql';
import { createSchema, createYoga } from 'graphql-yoga';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeferStream } from '@graphql-yoga/plugin-defer-stream';
import { dbCleanupPlugin } from '../db-cleanup-plugin.js';
import { requestLogPlugin } from '../request-log-plugin.js';
import type { AccounterContext, DbRequestState } from '../../shared/types/index.js';

type ContextBuildingArg = Parameters<
  NonNullable<ReturnType<typeof dbCleanupPlugin>['onContextBuilding']>
>[0];

/** Context carrying a real AbortController, as Yoga supplies per request. */
function buildContext(controller: AbortController) {
  return { request: { signal: controller.signal } } as unknown as AccounterContext;
}

function onContextBuilding(context: AccounterContext) {
  dbCleanupPlugin().onContextBuilding?.({ context } as unknown as ContextBuildingArg);
}

describe('dbCleanupPlugin', () => {
  it('initializes the disposal list', () => {
    const context = buildContext(new AbortController());

    onContextBuilding(context);

    expect(context.dbRequest?.clientsToDispose).toEqual([]);
  });

  it('disposes clients when the client cancels the request mid-execution', async () => {
    // The leak this guards against: urql aborts the in-flight query on every
    // keystroke, so execution never completes and `onExecuteDone` never fires.
    const controller = new AbortController();
    const context = buildContext(controller);
    onContextBuilding(context);

    const dispose = vi.fn().mockResolvedValue(undefined);
    context.dbRequest!.clientsToDispose.push({ dispose });

    controller.abort();

    await vi.waitFor(() => {
      expect(dispose).toHaveBeenCalledTimes(1);
      // Cleared so a later disposal pass cannot double-dispose.
      expect(context.dbRequest?.clientsToDispose).toEqual([]);
    });
  });

  it('defers disposal of a client whose operation is still running', async () => {
    // The caller hanging up does not stop the mutation this server is running.
    // A document upload that times out mid-OCR still has an INSERT ahead of it;
    // disposing here failed that write with "already disposed" and lost the work.
    const controller = new AbortController();
    const context = buildContext(controller);
    onContextBuilding(context);

    const dispose = vi.fn().mockResolvedValue(undefined);
    const disposeWhenIdle = vi.fn().mockResolvedValue(true); // deferred
    context.dbRequest!.clientsToDispose.push({ dispose, disposeWhenIdle });

    controller.abort();

    await vi.waitFor(() => {
      expect(disposeWhenIdle).toHaveBeenCalledTimes(1);
      // Still registered: it holds a connection the end-of-execution pass must release.
      expect(context.dbRequest?.clientsToDispose).toHaveLength(1);
    });
    expect(dispose).not.toHaveBeenCalled();
  });

  it('drops a client that disposed on the spot from the list', async () => {
    const controller = new AbortController();
    const context = buildContext(controller);
    onContextBuilding(context);

    const disposeWhenIdle = vi.fn().mockResolvedValue(false); // nothing in flight
    context.dbRequest!.clientsToDispose.push({
      dispose: vi.fn().mockResolvedValue(undefined),
      disposeWhenIdle,
    });

    controller.abort();

    await vi.waitFor(() => {
      expect(disposeWhenIdle).toHaveBeenCalledTimes(1);
      expect(context.dbRequest?.clientsToDispose).toEqual([]);
    });
  });

  it('keeps a client registered when its deferral fails', async () => {
    // A rejected deferral released nothing. Dropping the client here would
    // strand its checked-out connection with nothing left to release it.
    const controller = new AbortController();
    const context = buildContext(controller);
    onContextBuilding(context);

    const disposeWhenIdle = vi.fn().mockRejectedValue(new Error('boom'));
    context.dbRequest!.clientsToDispose.push({
      dispose: vi.fn().mockResolvedValue(undefined),
      disposeWhenIdle,
    });

    controller.abort();

    await vi.waitFor(() => {
      expect(disposeWhenIdle).toHaveBeenCalledTimes(1);
      expect(context.dbRequest?.clientsToDispose).toHaveLength(1);
    });
  });

  it('marks execution in flight, and clears it once execution is done', async () => {
    const context = buildContext(new AbortController());
    const plugin = dbCleanupPlugin();
    onContextBuilding(context);

    const dispose = vi.fn().mockResolvedValue(undefined);
    context.dbRequest!.clientsToDispose.push({ dispose });

    const hooks = plugin.onExecute!({ args: { contextValue: context } } as never) as {
      onExecuteDone: (payload: { result: unknown }) => Promise<void>;
    };
    // The window in which a DB client that has gone quiet belongs to a live
    // request rather than to a leak.
    expect(context.dbRequest?.executionInFlight).toBe(true);

    await hooks.onExecuteDone({ result: {} });

    expect(context.dbRequest?.executionInFlight).toBe(false);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('disposes clients registered after the abort listener was attached', async () => {
    // Clients are constructed during execution, well after context building.
    const controller = new AbortController();
    const context = buildContext(controller);
    onContextBuilding(context);

    const first = vi.fn().mockResolvedValue(undefined);
    const second = vi.fn().mockResolvedValue(undefined);
    context.dbRequest!.clientsToDispose.push({ dispose: first }, { dispose: second });

    controller.abort();

    await vi.waitFor(() => {
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
    });
  });

  it('handles a request that was already aborted before context building', () => {
    const controller = new AbortController();
    controller.abort();
    const context = buildContext(controller);

    // `addEventListener('abort')` never fires on an already-aborted signal, so
    // the plugin must handle this case explicitly rather than silently
    // attaching a listener that will never run.
    expect(() => onContextBuilding(context)).not.toThrow();
    expect(context.dbRequest?.clientsToDispose).toEqual([]);
  });

  it('does not throw when the context carries no request signal', () => {
    const context = {} as AccounterContext;

    expect(() => onContextBuilding(context)).not.toThrow();
    expect(context.dbRequest?.clientsToDispose).toEqual([]);
  });

  it('gives every request an id for DB log lines', () => {
    const context = buildContext(new AbortController());

    onContextBuilding(context);

    expect(context.dbRequest?.requestId).toEqual(expect.any(String));
    expect(context.dbRequest?.requestId).not.toHaveLength(0);
  });

  it('records the operation name, from the request or from the document', () => {
    const plugin = dbCleanupPlugin();

    const named = buildContext(new AbortController());
    onContextBuilding(named);
    plugin.onExecute!({ args: { contextValue: named, operationName: 'VatReport' } } as never);
    expect(named.dbRequest?.operationName).toBe('VatReport');

    const fromDocument = buildContext(new AbortController());
    onContextBuilding(fromDocument);
    plugin.onExecute!({
      args: { contextValue: fromDocument, document: parse('query AllCharges { __typename }') },
    } as never);
    expect(fromDocument.dbRequest?.operationName).toBe('AllCharges');

    const anonymous = buildContext(new AbortController());
    onContextBuilding(anonymous);
    plugin.onExecute!({
      args: { contextValue: anonymous, document: parse('{ __typename }') },
    } as never);
    expect(anonymous.dbRequest?.operationName).toBe('anonymous');
  });

  it.each([
    ['a query', '{ __typename }', undefined, 'query'],
    ['a mutation', 'mutation { __typename }', undefined, 'mutation'],
    ['the one that is run', 'query Read { a } mutation Write { b }', 'Write', 'mutation'],
    ['none that can be told', 'query Read { a } mutation Write { b }', undefined, null],
  ])('records the type of the operation: %s', (_, source, operationName, expected) => {
    const context = buildContext(new AbortController());
    onContextBuilding(context);
    expect(context.dbRequest?.operationType).toBeNull();
    dbCleanupPlugin().onExecute!({
      args: { contextValue: context, document: parse(source), operationName },
    } as never);
    expect(context.dbRequest?.operationType).toBe(expected);
  });

  it('marks the context once end-of-execution disposal has run, but not on abort', async () => {
    const controller = new AbortController();
    const context = buildContext(controller);
    const plugin = dbCleanupPlugin();
    onContextBuilding(context);

    const hooks = plugin.onExecute!({ args: { contextValue: context } } as never) as {
      onExecuteDone: (payload: { result: unknown }) => Promise<void>;
    };

    // An abort defers disposal; the end-of-execution pass still drains the list.
    controller.abort();
    await vi.waitFor(() => expect(context.dbRequest?.clientsToDispose).toEqual([]));
    expect(context.dbRequest?.disposed).toBe(false);

    await hooks.onExecuteDone({ result: {} });
    // From here on a newly constructed DB client must not hold a connection.
    expect(context.dbRequest?.disposed).toBe(true);
  });
});

describe('dbCleanupPlugin with a streamed (@defer) result', () => {
  /**
   * A real Yoga: the resolver registers a DB client the way TenantAwareDBClient does, so the test
   * sees whether the request's connection is released once Yoga is done with the result.
   */
  function deferYoga() {
    const dispose = vi.fn().mockResolvedValue(undefined);
    let state: DbRequestState | undefined;
    const schema = createSchema<AccounterContext>({
      typeDefs: /* GraphQL */ `
        type Query {
          hello: String
          slow: String
        }
      `,
      resolvers: {
        Query: {
          hello: (_parent, _args, context) => {
            state = context.dbRequest;
            context.dbRequest?.clientsToDispose.push({ dispose });
            return 'world';
          },
          slow: async () => {
            await new Promise(resolve => setTimeout(resolve, 5));
            return 'later';
          },
        },
      },
    });
    const server = createYoga({
      schema,
      logging: false,
      plugins: [requestLogPlugin(), dbCleanupPlugin(), useDeferStream()],
    });
    return { server, dispose, state: () => state };
  }

  async function postDeferred(server: ReturnType<typeof deferYoga>['server'], accept: string) {
    const response = await server.fetch('http://localhost/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept },
      body: JSON.stringify({ query: 'query Deferred { hello ... @defer { slow } }' }),
    });
    await response.text();
    return response;
  }

  beforeEach(() => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('releases the connection once the stream is sent', async () => {
    const { server, dispose, state } = deferYoga();

    const response = await postDeferred(server, 'multipart/mixed');

    expect(response.status).toBe(200);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(state()?.executionInFlight).toBe(false);
  });

  it('releases the connection when Yoga refuses to send the stream (406)', async () => {
    // The request accepts no streaming type, so Yoga answers 406 and drops the stream unread. Its
    // end never comes, and nothing aborts the request (the response finished normally), so without
    // this the client kept its connection until the watchdog reclaimed it as a leak.
    const { server, dispose, state } = deferYoga();

    const response = await postDeferred(server, 'application/json');

    expect(response.status).toBe(406);
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
    expect(state()?.executionInFlight).toBe(false);
    expect(state()?.disposed).toBe(true);
  });

  it('releases the connection when the client leaves before the stream starts', async () => {
    // Over a real socket: the HTTP adapter finds it closed when the result is ready, and cancels the
    // response body, which closes the stream (since graphql-yoga 6.2.1). The abort itself only defers
    // the disposal (`disposeWhenIdle` answers true), since the operation is still running then.
    const { promise: resolverReached, resolve: reachResolver } = Promise.withResolvers<void>();
    const { promise: clientGone, resolve: releaseResolver } = Promise.withResolvers<void>();
    const dispose = vi.fn().mockResolvedValue(undefined);
    const disposeWhenIdle = vi.fn().mockResolvedValue(true);
    let state: DbRequestState | undefined;
    const yoga = createYoga({
      schema: createSchema<AccounterContext>({
        typeDefs: /* GraphQL */ `
          type Query {
            hello: String
            slow: String
          }
        `,
        resolvers: {
          Query: {
            hello: async (_parent, _args, context) => {
              state = context.dbRequest;
              state?.clientsToDispose.push({ dispose, disposeWhenIdle });
              context.request.signal.addEventListener('abort', () => releaseResolver());
              reachResolver();
              await clientGone;
              return 'world';
            },
            slow: () => 'later',
          },
        },
      }),
      logging: false,
      plugins: [requestLogPlugin(), dbCleanupPlugin(), useDeferStream()],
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
      client.end(JSON.stringify({ query: 'query Deferred { hello ... @defer { slow } }' }));
      await resolverReached;
      client.destroy();

      await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
      expect(disposeWhenIdle).toHaveBeenCalledTimes(1);
      expect(state?.executionInFlight).toBe(false);
      expect(state?.disposed).toBe(true);
      // Closing the stream also ends the operation for the request log, which wrote no line before.
      const lines = vi.mocked(process.stdout.write).mock.calls.map(([line]) => String(line));
      const operationLines = lines.filter(line => line.includes('"graphql-operation"'));
      expect(operationLines).toHaveLength(1);
      expect(JSON.parse(operationLines[0]!)).toMatchObject({
        operationName: 'Deferred',
        aborted: true,
      });
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });
});
