import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'graphql';
import {
  getUrqlClient,
  operationContextForBusiness,
  resetUrqlClient,
  setUrqlAccessTokenProvider,
} from '../urql.js';

/**
 * The header as it leaves the real urql client, after urql merges its own `accept`, the client's
 * options, the operation's and the auth exchange's headers.
 */

// Parsed rather than tagged: the fake response below answers it, not the app's schema, so
// `yarn graphql:validate` (which checks every tagged document in the client) must not see it.
const QUERY = parse('query Accept { a }');

describe('the accept header of urql requests', () => {
  const send = vi.fn<typeof fetch>();

  beforeEach(() => {
    send.mockImplementation(
      async () =>
        new Response('{"data":{"a":1}}', { headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', send);
    setUrqlAccessTokenProvider(async () => 'token-1');
    resetUrqlClient();
  });

  afterEach(() => {
    resetUrqlClient();
    setUrqlAccessTokenProvider(null);
    vi.unstubAllGlobals();
    send.mockReset();
  });

  const sentHeaders = () => new Headers(send.mock.calls[0]![1]!.headers);

  it('asks for application/json first, which the API proxy compresses', async () => {
    const result = await getUrqlClient().query(QUERY, {}).toPromise();

    expect(result.data).toEqual({ a: 1 });
    expect(sentHeaders().get('accept')).toBe('application/json, text/event-stream, multipart/mixed');
    expect(sentHeaders().get('authorization')).toBe('Bearer token-1');
  });

  it('keeps it on an operation sent to a single business', async () => {
    await getUrqlClient().query(QUERY, {}, operationContextForBusiness('business-a')).toPromise();

    expect(sentHeaders().get('accept')).toBe('application/json, text/event-stream, multipart/mixed');
    expect(sentHeaders().get('x-business-scope')).toBe('business-a');
  });
});
