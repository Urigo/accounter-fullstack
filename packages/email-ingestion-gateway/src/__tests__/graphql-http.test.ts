import { describe, expect, it, vi } from 'vitest';
import { GraphQLRequestError, operationNameOf, requestGraphQL } from '../graphql/http.js';

const URL_ = 'http://server.test/graphql';
const QUERY = 'mutation IngestEmail($input: IngestEmailInput!) { ingestEmail(input: $input) { id } }';
const VARIABLES = { input: { secret: 'payload-value' } };

function respond(body: string, init: { status?: number; type?: string | null } = {}) {
  const headers = new Headers();
  const type = init.type === undefined ? 'application/json' : init.type;
  if (type) headers.set('Content-Type', type);
  return vi.fn(async (_url: URL | string, _init?: RequestInit) =>
    new Response(body, { status: init.status ?? 200, headers }),
  );
}

function send(fetchFn: ReturnType<typeof respond>, headers?: Record<string, string>) {
  return requestGraphQL<{ ingestEmail: { id: string } }>({
    url: URL_,
    query: QUERY,
    variables: VARIABLES,
    headers: { 'X-Gateway-CP-Token': 'token', ...headers },
    fetch: fetchFn as unknown as typeof fetch,
  });
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => expect.unreachable('the request should have failed'),
    (error: unknown) => error,
  );
}

describe('requestGraphQL — the request', () => {
  it('POSTs the document, variables and operation name as JSON', async () => {
    const fetchFn = respond(JSON.stringify({ data: { ingestEmail: { id: '1' } } }));
    const signal = AbortSignal.timeout(60_000);
    await requestGraphQL({
      url: URL_,
      query: QUERY,
      variables: VARIABLES,
      headers: { 'X-Gateway-CP-Token': 'token' },
      signal,
      fetch: fetchFn as unknown as typeof fetch,
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(String(url)).toBe(URL_);
    expect(init?.method).toBe('POST');
    expect(init?.signal).toBe(signal);
    const headers = new Headers(init?.headers);
    expect(Object.fromEntries(headers)).toEqual({
      accept: 'application/graphql-response+json, application/json',
      'content-type': 'application/json',
      'x-gateway-cp-token': 'token',
    });
    expect(init?.body).toBe(
      JSON.stringify({ query: QUERY, variables: VARIABLES, operationName: 'IngestEmail' }),
    );
  });

  it("keeps the caller's Accept and Content-Type", async () => {
    const fetchFn = respond(JSON.stringify({ data: {} }));
    await send(fetchFn, { Accept: 'application/json', 'Content-Type': 'application/json; x=1' });
    const headers = new Headers(fetchFn.mock.calls[0]![1]?.headers);
    expect(headers.get('Accept')).toBe('application/json');
    expect(headers.get('Content-Type')).toBe('application/json; x=1');
  });

  it('leaves out the operation name of an anonymous operation', async () => {
    const fetchFn = respond(JSON.stringify({ data: {} }));
    await requestGraphQL({ url: URL_, query: '{ a }', fetch: fetchFn as unknown as typeof fetch });
    expect(JSON.parse(fetchFn.mock.calls[0]![1]?.body as string)).toEqual({ query: '{ a }' });
  });
});

describe('requestGraphQL — the answer', () => {
  it('resolves to the data', async () => {
    await expect(send(respond(JSON.stringify({ data: { ingestEmail: { id: '1' } } })))).resolves
      .toEqual({ ingestEmail: { id: '1' } });
  });

  it('reads application/graphql-response+json too', async () => {
    const fetchFn = respond(JSON.stringify({ data: { ok: true } }), {
      type: 'application/graphql-response+json; charset=utf-8',
    });
    await expect(send(fetchFn)).resolves.toEqual({ ok: true });
  });

  it('resolves to undefined when the result has no data', async () => {
    await expect(send(respond('{}'))).resolves.toBeUndefined();
  });

  it('throws GraphQL errors in a 200 as a GraphQLRequestError', async () => {
    const body = JSON.stringify({ data: null, errors: [{ message: 'boom', extensions: { code: 'X' } }] });
    const error = await rejectionOf(send(respond(body)));
    expect(error).toBeInstanceOf(GraphQLRequestError);
    const { response, message } = error as GraphQLRequestError;
    expect(message).toBe('boom');
    expect(response.status).toBe(200);
    expect(response.body).toBe(body);
    expect(response.data).toBeNull();
    expect(response.errors).toEqual([{ message: 'boom', extensions: { code: 'X' } }]);
  });

  it('reads a single error object as a list of one', async () => {
    const error = await rejectionOf(send(respond(JSON.stringify({ errors: { message: 'one' } }))));
    expect((error as GraphQLRequestError).response.errors).toEqual([{ message: 'one' }]);
  });

  it('ignores an empty errors list', async () => {
    await expect(send(respond(JSON.stringify({ data: { a: 1 }, errors: [] })))).resolves.toEqual({
      a: 1,
    });
  });

  it('throws a non-2xx answer with its GraphQL errors', async () => {
    const fetchFn = respond(JSON.stringify({ errors: [{ message: 'server down' }] }), { status: 500 });
    const error = await rejectionOf(send(fetchFn));
    expect(error).toBeInstanceOf(GraphQLRequestError);
    expect((error as GraphQLRequestError).message).toBe('server down');
    expect((error as GraphQLRequestError).response.status).toBe(500);
  });

  it('throws a non-2xx answer that is not GraphQL with its status and body', async () => {
    const html = '<html><body>Bad gateway</body></html>';
    const error = await rejectionOf(send(respond(html, { status: 502, type: 'text/html' })));
    expect(error).toBeInstanceOf(GraphQLRequestError);
    const { response, message } = error as GraphQLRequestError;
    expect(message).toBe('GraphQL Error (Code: 502)');
    expect(response.body).toBe(html);
    expect(response.errors).toBeUndefined();
  });

  it('throws a plain Error for a 2xx answer that is not a GraphQL result', async () => {
    const error = await rejectionOf(send(respond('<!doctype html>', { type: 'text/html' })));
    expect(error).not.toBeInstanceOf(GraphQLRequestError);
    expect((error as Error).message).toMatch(/^Invalid execution result: result is not object/);
  });

  it('throws the parse error for a 2xx answer with broken JSON', async () => {
    await expect(send(respond('{"data":'))).rejects.toBeInstanceOf(SyntaxError);
  });

  it.each([
    ['data', { data: [1] }, 'data is not plain object'],
    ['extensions', { data: {}, extensions: 5 }, 'extensions is not plain object'],
    ['errors', { errors: 5 }, 'errors is not plain object OR array'],
  ])('throws when %s has the wrong shape', async (_field, result, reason) => {
    await expect(send(respond(JSON.stringify(result)))).rejects.toThrow(
      `Invalid execution result: ${reason}`,
    );
  });

  it('passes a transport failure through as fetch threw it', async () => {
    const failure = new TypeError('fetch failed');
    const fetchFn = vi.fn(async () => {
      throw failure;
    });
    await expect(send(fetchFn as unknown as ReturnType<typeof respond>)).rejects.toBe(failure);
  });

  it('keeps the request out of the error', async () => {
    const error = await rejectionOf(
      send(respond(JSON.stringify({ errors: [{ message: 'no' }] }), { status: 400 })),
    );
    expect((error as Error).message).not.toContain('payload-value');
    expect(JSON.stringify(error)).not.toContain('payload-value');
    expect(JSON.stringify(error)).not.toContain('IngestEmailInput');
  });
});

describe('operationNameOf', () => {
  it.each([
    ['a named operation', QUERY, 'IngestEmail'],
    ['an anonymous operation', 'query { a }', undefined],
    ['the shorthand query', '{ a }', undefined],
    ['an operation after a fragment', 'fragment F on Q { a }\nquery Named { ...F }', 'Named'],
    ['an operation before a fragment', 'query Named { ...F }\nfragment F on Q { a }', 'Named'],
    ['two operations', 'query A { a } query B { b }', undefined],
    ['a keyword in a comment', '# query Fake { x }\nmutation Real($v: Int = 1) { a(v: $v) }', 'Real'],
    ['a keyword in a string', 'query Q { a(s: "query Other { }") }', 'Q'],
    ['a keyword in a block string', 'query Q { a(s: """query Other""") }', 'Q'],
    ['a directive before the selection', 'query @live { a }', undefined],
    ['an object default value', 'mutation M($x: In = {a: {b: 1}}) { a }', 'M'],
    ['a subscription', 'subscription OnEvent { event }', 'OnEvent'],
  ])('reads %s', (_case, document, name) => {
    expect(operationNameOf(document)).toBe(name);
  });
});
