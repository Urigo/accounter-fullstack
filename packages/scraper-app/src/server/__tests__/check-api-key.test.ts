import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { checkApiKey } from '../graphql/check-api-key.js';

const SERVER_URL = 'http://localhost:4000/graphql';
const API_KEY = 'scraper-key-1';

let fetchSpy: MockInstance<typeof globalThis.fetch>;

function mockReply(body: unknown, init: { status?: number; contentType?: string } = {}) {
  fetchSpy.mockResolvedValue(
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status: init.status ?? 200,
      headers: { 'content-type': init.contentType ?? 'application/json' },
    }),
  );
}

const memberships = (...businesses: { businessId: string; businessName: string | null }[]) => ({
  data: { userContext: { memberships: businesses } },
});

const check = () => checkApiKey(SERVER_URL, API_KEY);

beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, 'fetch');
});

afterEach(() => {
  fetchSpy.mockRestore();
});

describe('checkApiKey', () => {
  it('asks with the header the uploads send, and says which business the key belongs to', async () => {
    mockReply(memberships({ businessId: 'a-1', businessName: 'Example Ltd' }));

    expect(await check()).toEqual({
      ok: true,
      latencyMs: expect.any(Number),
      business: { accounterId: 'a-1', name: 'Example Ltd' },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(SERVER_URL);
    const headers = new Headers(init?.headers);
    expect(headers.get('X-API-Key')).toBe(API_KEY);
    expect(headers.get('Authorization')).toBeNull();
  });

  it('takes a key whose business has no name', async () => {
    mockReply(memberships({ businessId: 'a-1', businessName: null }));
    expect(await check()).toMatchObject({ ok: true, business: { accounterId: 'a-1' } });
  });

  it('names no business for a key with none, or with several', async () => {
    mockReply(memberships());
    expect(await check()).not.toHaveProperty('business');
    mockReply(
      memberships(
        { businessId: 'a-1', businessName: 'Example Ltd' },
        { businessId: 'a-2', businessName: 'Second Ltd' },
      ),
    );
    expect(await check()).not.toHaveProperty('business');
  });

  it.each([
    ['the server says so with a status', { errors: [{ message: 'nope' }] }, 401],
    [
      'the answer says so',
      { errors: [{ message: 'Authentication required', extensions: { code: 'UNAUTHENTICATED' } }] },
      200,
    ],
  ])('refuses a key Accounter does not accept, when %s', async (_how, body, status) => {
    mockReply(body, { status });
    const result = await check();
    expect(result).toMatchObject({ ok: false });
    expect(result).toHaveProperty(
      'error',
      expect.stringContaining('Accounter does not accept this API key'),
    );
  });

  it.each(['FORBIDDEN', 'GRAPHQL_VALIDATION_FAILED'])(
    'takes a key the server knows but cannot describe (%s)',
    async code => {
      mockReply({ errors: [{ message: 'no answer', extensions: { code } }] });
      expect(await check()).toEqual({ ok: true, latencyMs: expect.any(Number) });
    },
  );

  it.each([
    // Anything serving a single-page app answers an unknown path with index.html and a 200.
    ['a web page', '<!doctype html>\n<html lang="en"></html>', 200],
    ['JSON that is not a GraphQL result', { hello: 'world' }, 200],
    ['a page that is not there', { error: 'not-found' }, 404],
  ])('says the address is wrong when it gives %s', async (_what, body, status) => {
    mockReply(body, { status });
    expect(await check()).toMatchObject({
      ok: false,
      error: expect.stringContaining(`${SERVER_URL} is not Accounter's GraphQL endpoint`),
    });
  });

  it('reports any other GraphQL error, and the status and body of a failed response', async () => {
    mockReply({ errors: [{ message: 'Something broke' }] });
    expect(await check()).toMatchObject({ ok: false, error: 'Something broke' });

    mockReply('nope', { status: 502, contentType: 'text/plain' });
    expect(await check()).toMatchObject({ ok: false, error: 'HTTP 502: nope' });
  });

  it('says so when the server cannot be reached, or takes too long', async () => {
    fetchSpy.mockRejectedValue(new TypeError('fetch failed'));
    expect(await check()).toMatchObject({
      ok: false,
      error: expect.stringContaining(`Could not reach ${SERVER_URL}`),
    });

    fetchSpy.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    expect(await check()).toMatchObject({
      ok: false,
      error: expect.stringContaining('did not answer in 10 seconds'),
    });
  });

  it('never puts the key in an error', async () => {
    mockReply('nope', { status: 500 });
    expect(JSON.stringify(await check())).not.toContain(API_KEY);
  });
});
