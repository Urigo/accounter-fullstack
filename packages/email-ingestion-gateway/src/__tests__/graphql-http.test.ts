import { describe, expect, it, vi } from 'vitest';
import { GraphQLRequestError, requestGraphQL } from '../graphql/http.js';

const QUERY = '\n  mutation IngestEmail($input: In!) {\n    ingestEmail(input: $input) { id }\n  }\n';
const VARIABLES = { input: { secret: 'payload-value' } };

function send(body: string, status = 200) {
  const fetchFn = vi.fn<typeof fetch>(async () => new Response(body, { status }));
  const result = requestGraphQL({
    url: 'http://server.test/graphql',
    query: QUERY,
    variables: VARIABLES,
    headers: { 'X-Gateway-CP-Token': 'token' },
    fetch: fetchFn,
  });
  return { fetchFn, result };
}

describe('requestGraphQL', () => {
  it('POSTs the operation, its variables and its name, and resolves to the data', async () => {
    const { fetchFn, result } = send('{"data":{"ingestEmail":{"id":"1"}}}');

    await expect(result).resolves.toEqual({ ingestEmail: { id: '1' } });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('http://server.test/graphql');
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      // Without the first type, the server answers some errors with a 200.
      accept: 'application/graphql-response+json, application/json',
      'content-type': 'application/json',
      'x-gateway-cp-token': 'token',
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      query: QUERY,
      variables: VARIABLES,
      operationName: 'IngestEmail',
    });
  });

  it.each([
    ['GraphQL errors in a 200', 200, '{"data":null,"errors":[{"message":"boom"}]}', 'boom'],
    ['a non-2xx answer with GraphQL errors', 401, '{"errors":[{"message":"no"}]}', 'no'],
    ['a non-2xx answer that is not JSON', 502, '<html>', 'GraphQL Error (Code: 502)'],
  ])('throws %s, without the request', async (_name, status, body, message) => {
    const error = await send(body, status).result.catch((e: unknown) => e);

    expect(error).toBeInstanceOf(GraphQLRequestError);
    expect(error).toMatchObject({ message, response: { status, body } });
    expect(JSON.stringify(error)).not.toContain('payload-value');
  });

  it('throws another error for a 2xx answer that is not JSON', async () => {
    const error = await send('<html>').result.catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(GraphQLRequestError);
  });
});
