import type { RequestParameters } from 'relay-runtime';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { fetchGraphQL } from '../network.js';

/** Relay's requests in a build with Accounter's own sessions; `network.test.ts` has the rest. */

const fetchMock = vi.hoisted(() => {
  vi.stubEnv('VITE_AUTH_SESSIONS', '1');
  return vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
});

const QUERY = {
  name: 'ListQuery',
  operationKind: 'query',
  text: 'query ListQuery { charges { totalCount } }',
} as RequestParameters;

const send = (...args: Parameters<typeof fetchGraphQL>): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const sent = fetchGraphQL(...args);
    if (!('subscribe' in sent)) {
      throw new Error('Expected an observable');
    }
    sent.subscribe({ next: resolve, error: reject });
  });

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async () =>
      new Response('{"data":{"charges":{"totalCount":1}}}', {
        headers: { 'content-type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('carries the session cookie, and no token', async () => {
  await send(QUERY, {}, {});

  const [, init] = fetchMock.mock.calls[0]!;
  expect(init.credentials).toBe('include');
  expect(new Headers(init.headers).has('authorization')).toBe(false);
});

it('carries the session cookie with an upload', async () => {
  await send({ ...QUERY, name: 'UploadMutation', operationKind: 'mutation' }, {}, {}, {
    'file.0': new Blob(['pdf']),
  });

  const [, init] = fetchMock.mock.calls[0]!;
  expect(init.body).toBeInstanceOf(FormData);
  expect(init.credentials).toBe('include');
});
