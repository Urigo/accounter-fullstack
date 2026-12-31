import { vi } from 'vitest';
import { clearServerToken } from '../../lib/api.js';

/** Token the mocked `/api/token` endpoint hands out in UI tests. */
export const TEST_SERVER_TOKEN = 'test-server-token';

type FetchHandler = (url: string, options?: RequestInit) => Promise<Response> | Response;

/**
 * Stubs `fetch` so `/api/token` is answered like the real server does, and every other request
 * goes to `handler`. Also drops any cached token from an earlier test.
 */
export function stubFetch(handler: FetchHandler) {
  clearServerToken();
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/api/token') {
      return {
        ok: true,
        json: async () => ({ token: TEST_SERVER_TOKEN }),
      } as Response;
    }
    return handler(url, options);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
