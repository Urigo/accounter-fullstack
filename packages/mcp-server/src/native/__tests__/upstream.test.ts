import { describe, expect, it } from 'vitest';
import { UpstreamError } from '../../upstream/graphql-client.js';
import { NativeUpstream, UpstreamRefusal } from '../upstream.js';
import { fakeServer, GUILD, HANG, HOLDINGS } from './native-harness.js';

const context = { correlationId: 'corr-1', authorization: 'Bearer t', businessScope: [GUILD] };
const QUERY = 'query { allTags { id } }';
const MUTATION = 'mutation { addTag(name: "x") }';

describe('NativeUpstream.execute', () => {
  it('hands back data, errors and extensions together', async () => {
    const answer = {
      data: { a: 1, b: null },
      errors: [{ message: 'nope', path: ['b'], extensions: { code: 'FORBIDDEN' } }],
      extensions: { transaction: { mode: 'atomic' as const, committed: false } },
    };
    const server = fakeServer({ execute: () => answer });

    await expect(server.graphql.execute({ query: QUERY, kind: 'query' }, context)).resolves.toEqual(
      answer,
    );
  });

  it('treats a GraphQL body as the answer whatever the status', async () => {
    const body = { errors: [{ message: 'Syntax Error', extensions: { code: 'GRAPHQL_PARSE_FAILED' } }] };
    const server = fakeServer({ execute: () => ({ status: 400, body }) });

    await expect(server.graphql.execute({ query: 'query {', kind: 'query' }, context)).resolves.toEqual(
      body,
    );
    expect(server.executed).toHaveLength(1);
  });

  it('names itself, the caller and the scope on every request', async () => {
    const server = fakeServer();

    await server.graphql.execute(
      { query: QUERY, kind: 'query' },
      { ...context, businessScope: [GUILD, HOLDINGS] },
    );

    expect(server.executed[0]!.headers).toMatchObject({
      'x-agent-client': 'accounter-mcp/test',
      authorization: 'Bearer t',
      'x-correlation-id': 'corr-1',
      'x-business-scope': `${GUILD},${HOLDINGS}`,
      accept: 'application/json',
      'content-type': 'application/json',
    });
  });

  it('sends no scope header for an empty scope, and no confirm header unasked', async () => {
    const server = fakeServer();

    await server.graphql.execute({ query: QUERY, kind: 'query' }, { correlationId: 'c', businessScope: [] });

    expect(server.executed[0]!.headers['x-business-scope']).toBeUndefined();
    expect(server.executed[0]!.headers['x-agent-confirm']).toBeUndefined();
    expect(server.executed[0]!.headers['authorization']).toBeUndefined();
  });

  it('sends a confirmation token in its header', async () => {
    const server = fakeServer();

    await server.graphql.execute({ query: MUTATION, kind: 'mutation', confirm: 'c1.x.y' }, context);

    expect(server.executed[0]!.headers['x-agent-confirm']).toBe('c1.x.y');
  });

  describe('when the server cannot be reached', () => {
    it('repeats a read twice more, and reports the last failure', async () => {
      const server = fakeServer({ execute: () => new Error('ECONNRESET') });

      await expect(server.graphql.execute({ query: QUERY, kind: 'query' }, context)).rejects.toThrow(
        'The server could not be reached',
      );
      expect(server.executed).toHaveLength(3);
    });

    it('returns the answer of a read that succeeds on a later attempt', async () => {
      const server = fakeServer({
        execute: (_request, index) => (index === 0 ? { status: 502 } : { data: { ok: true } }),
      });

      await expect(server.graphql.execute({ query: QUERY, kind: 'query' }, context)).resolves.toEqual({
        data: { ok: true },
      });
      expect(server.executed).toHaveLength(2);
    });

    it('never repeats a write', async () => {
      const server = fakeServer({ execute: () => ({ status: 502 }) });

      await expect(
        server.graphql.execute({ query: MUTATION, kind: 'mutation' }, context),
      ).rejects.toBeInstanceOf(UpstreamError);
      expect(server.executed).toHaveLength(1);
    });
  });

  describe('when the server does not answer in time', () => {
    it('says a write may still succeed, and that it must not be repeated', async () => {
      const server = fakeServer({ execute: () => HANG, timeoutMs: 20 });

      const error = await server.graphql
        .execute({ query: MUTATION, kind: 'mutation' }, context)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(UpstreamError);
      expect((error as UpstreamError).code).toBe('TIMEOUT_ERROR');
      expect((error as UpstreamError).retryable).toBe(false);
      expect((error as UpstreamError).message).toContain('may yet succeed');
      expect(server.executed).toHaveLength(1);
    });

    it('does not repeat a long-running read: it would only time out again', async () => {
      const server = fakeServer({ execute: () => HANG, timeoutMs: 10, longRunningTimeoutMs: 30 });

      await expect(
        server.graphql.execute({ query: QUERY, kind: 'query', longRunning: true }, context),
      ).rejects.toMatchObject({ code: 'TIMEOUT_ERROR' });
      expect(server.executed).toHaveLength(1);
    });

    it('repeats a short read', async () => {
      const server = fakeServer({ execute: () => HANG, timeoutMs: 10 });

      await expect(
        server.graphql.execute({ query: QUERY, kind: 'query' }, context),
      ).rejects.toMatchObject({ code: 'TIMEOUT_ERROR' });
      expect(server.executed).toHaveLength(3);
    });
  });

  describe('when the answer is not GraphQL', () => {
    it.each([401, 403, 404, 413, 429])('a %i is a refusal: nothing ran', async status => {
      const server = fakeServer({ execute: () => ({ status }) });

      const error = await server.graphql
        .execute({ query: MUTATION, kind: 'mutation' }, context)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(UpstreamRefusal);
      expect((error as UpstreamRefusal).retryable).toBe(false);
      expect((error as UpstreamRefusal).message).toContain(String(status));
    });

    it('a 5xx is not: what ran is unknown, and a read may be repeated', async () => {
      const server = fakeServer({ execute: () => ({ status: 500, body: 'oops' }) });

      const error = await server.graphql
        .execute({ query: MUTATION, kind: 'mutation' }, context)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(UpstreamError);
      expect(error).not.toBeInstanceOf(UpstreamRefusal);
      expect((error as UpstreamError).retryable).toBe(true);
    });

    it('a 200 that is not GraphQL is reported as such', async () => {
      const server = fakeServer({ execute: () => ({ status: 200, body: '<html>' }) });

      await expect(server.graphql.execute({ query: QUERY, kind: 'query' }, context)).rejects.toThrow(
        'not GraphQL',
      );
    });
  });
});

describe('NativeUpstream.search', () => {
  it('posts the request to <endpoint>/schema and returns the body', async () => {
    const server = fakeServer({ search: () => ({ sdl: 'type Tag', coordinates: ['Tag'] }) });

    const found = await server.graphql.search({ q: ['tags'], coordinates: ['Tag'] }, context);

    expect(found).toMatchObject({ sdl: 'type Tag', coordinates: ['Tag'], operations: [], unknown: [] });
    expect(server.sent[0]).toMatchObject({
      url: 'http://accounter.test/graphql/schema',
      method: 'POST',
      body: { q: ['tags'], coordinates: ['Tag'] },
    });
    expect(server.sent[0]!.body).not.toHaveProperty('budget');
    expect(server.sent[0]!.headers['accept']).toBe('application/json');
  });

  it('reports a failed search with the server’s reason', async () => {
    const graphql = new NativeUpstream({
      endpoint: 'http://accounter.test/graphql',
      timeoutMs: 1000,
      agentClient: 'accounter-mcp/test',
      fetchImpl: (async () => new Response('budget must be a number', { status: 400 })) as typeof fetch,
    });

    await expect(graphql.search({ q: ['x'] }, context)).rejects.toThrow(
      'Schema search answered 400: budget must be a number',
    );
  });
});

describe('NativeUpstream.operation', () => {
  const operations = [
    {
      name: 'tags',
      kind: 'query' as const,
      description: 'All tags',
      variables: '',
      rootFields: ['allTags'],
      document: QUERY,
    },
  ];

  it('finds a catalog operation by name, and null for an unknown one', async () => {
    const server = fakeServer({ operations });

    await expect(server.graphql.operation('tags', context)).resolves.toMatchObject({ name: 'tags' });
    await expect(server.graphql.operation('nope', context)).resolves.toBeNull();
    expect(server.graphql.operationNames()).toEqual(['tags']);
  });

  it('reuses the catalog until it is stale, then fetches it again', async () => {
    let now = 0;
    let fetched = 0;
    const graphql = new NativeUpstream({
      endpoint: 'http://accounter.test/graphql',
      timeoutMs: 1000,
      agentClient: 'accounter-mcp/test',
      catalogTtlMs: 1000,
      now: () => now,
      fetchImpl: (async () => {
        fetched += 1;
        return new Response(JSON.stringify({ operations }), { status: 200 });
      }) as typeof fetch,
    });

    await graphql.operation('tags', context);
    now = 900;
    await graphql.operation('tags', context);
    expect(fetched).toBe(1);

    now = 1200;
    await graphql.operation('tags', context);
    expect(fetched).toBe(2);
  });

  it('knows no names before the catalog was fetched', () => {
    expect(fakeServer().graphql.operationNames()).toEqual([]);
  });
});
