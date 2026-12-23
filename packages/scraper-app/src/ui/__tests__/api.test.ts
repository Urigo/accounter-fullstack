// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  clearServerToken,
  saveSettings,
  serverToken,
  vaultEvents,
  vaultExport,
  vaultOpen,
} from '../lib/api.js';
import { TEST_SERVER_TOKEN, stubFetch } from './helpers/fetch.js';

afterEach(() => {
  clearServerToken();
  vi.unstubAllGlobals();
});

function okFetch(body: unknown = { ok: true }) {
  return stubFetch(() => ({ ok: true, json: async () => body }) as Response);
}

describe('vaultOpen', () => {
  it('POSTs the file contents, password and file name as JSON', async () => {
    const fetchMock = okFetch();
    await vaultOpen('BLOB', 'pw', 'mine.vault');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/vault/open',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ blob: 'BLOB', password: 'pw', fileName: 'mine.vault' }),
      }),
    );
  });

  it('sends the server token on every API request', async () => {
    const fetchMock = okFetch();
    await vaultOpen('BLOB', 'pw', 'mine.vault');
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/vault/open');
    expect(call).toBeTruthy();
    const headers = new Headers((call![1] as RequestInit).headers);
    expect(headers.get('X-Scraper-Token')).toBe(TEST_SERVER_TOKEN);
  });

  it('reads the server token once and reuses it', async () => {
    const fetchMock = okFetch();
    const [a, b] = await Promise.all([serverToken(), serverToken()]);
    expect(a).toBe(TEST_SERVER_TOKEN);
    expect(b).toBe(TEST_SERVER_TOKEN);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/token')).toHaveLength(1);
  });

  it('throws ApiError with the status on a wrong password', async () => {
    stubFetch(() => ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'wrong-password' }),
    }) as Response);
    const err = await vaultOpen('B', 'x', 'f').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
  });
});

describe('vault-changed events', () => {
  it('fires after a request that edits the vault', async () => {
    okFetch({});
    const listener = vi.fn();
    vaultEvents.addEventListener('vault-changed', listener);
    await saveSettings({ showBrowser: true });
    vaultEvents.removeEventListener('vault-changed', listener);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('does not fire for session requests such as export', async () => {
    okFetch({ blob: 'b', revision: 1, fileName: 'f' });
    const listener = vi.fn();
    vaultEvents.addEventListener('vault-changed', listener);
    await vaultExport('session-1');
    vaultEvents.removeEventListener('vault-changed', listener);
    expect(listener).not.toHaveBeenCalled();
  });
});
