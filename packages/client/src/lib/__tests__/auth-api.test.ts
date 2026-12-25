import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allowConnection,
  AuthApiError,
  authErrorCode,
  denyConnection,
  endThisSession,
  fetchConnectionRequest,
  fetchSignInMethods,
  redeemSignInLink,
  sendSignInLink,
  startGoogle,
} from '../auth-api.js';

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();

const answer = (body: unknown, status = 200): Response =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

/** The last call made, as the server would see it. */
function lastCall(): { address: string; init: RequestInit; body: unknown } {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return {
    address: url.href,
    init,
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  };
}

beforeEach(() => {
  vi.stubEnv('VITE_GRAPHQL_URL', 'https://api.example.test/graphql');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the sign-in endpoints', () => {
  it("stand on the API's origin, and are sent the session cookie", async () => {
    const methods = { google: true, email: true, passkey: false, auth0: false };
    fetchMock.mockResolvedValue(answer({ methods }));

    await expect(fetchSignInMethods()).resolves.toEqual(methods);

    expect(lastCall().address).toBe('https://api.example.test/auth/config');
    expect(lastCall().init.credentials).toBe('include');
  });

  it('take what the person entered as JSON in the body, never in the address', async () => {
    fetchMock.mockResolvedValue(answer({ status: 'SENT' }));

    await sendSignInLink({ email: 'dana@example.com', returnTo: '/charges' });

    const { address, init, body } = lastCall();
    expect(address).toBe('https://api.example.test/auth/email/start');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(body).toEqual({ email: 'dana@example.com', returnTo: '/charges' });
  });

  it('hand back where to go next', async () => {
    fetchMock.mockResolvedValueOnce(answer({ url: 'https://accounts.example/auth' }));
    await expect(startGoogle({ returnTo: '/charges' })).resolves.toBe(
      'https://accounts.example/auth',
    );

    const outcome = { status: 'SIGNED_IN', returnTo: '/charges' };
    fetchMock.mockResolvedValueOnce(answer(outcome));
    await expect(redeemSignInLink({ email: 'a@b.co', token: 't' })).resolves.toEqual(outcome);
  });

  it('end the session with a request that a link from another site cannot make', async () => {
    fetchMock.mockResolvedValue(answer({ status: 'SIGNED_OUT' }));

    await endThisSession();

    expect(lastCall().init.method).toBe('POST');
    expect(lastCall().init.headers).toEqual({ 'content-type': 'application/json' });
  });
});

describe('connecting an app', () => {
  it('names the request in the address, whatever it is made of', async () => {
    fetchMock.mockResolvedValue(answer({ app: { name: null, address: null } }));

    await fetchConnectionRequest('../sign-out?');

    expect(lastCall().address).toBe(
      'https://api.example.test/oauth/interaction/..%2Fsign-out%3F/details',
    );
  });

  it('sends the access the person chose, or that they refuse', async () => {
    fetchMock.mockImplementation(async () => answer({ redirectTo: 'https://app.example/cb' }));

    const allowed = { access: 'READ', accountId: 'account-1' } as const;
    await expect(allowConnection('uid-1', allowed)).resolves.toBe('https://app.example/cb');
    expect(lastCall().address).toBe('https://api.example.test/oauth/interaction/uid-1/allow');
    expect(lastCall().body).toEqual(allowed);

    await expect(denyConnection('uid-1')).resolves.toBe('https://app.example/cb');
    expect(lastCall().address).toBe('https://api.example.test/oauth/interaction/uid-1/deny');
  });
});

describe('a call that fails', () => {
  const failure = async (): Promise<unknown> =>
    fetchSignInMethods().then(
      () => 'none',
      (error: unknown) => error,
    );

  it("carries the server's code", async () => {
    fetchMock.mockResolvedValue(answer({ error: { code: 'RATE_LIMITED', message: 'no' } }, 429));

    const error = await failure();
    expect(error).toBeInstanceOf(AuthApiError);
    expect(authErrorCode(error)).toBe('RATE_LIMITED');
  });

  it('says that the server gave no answer', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    expect(authErrorCode(await failure())).toBe('UNREACHABLE');
  });

  it('is unavailable when something else than the server answered', async () => {
    fetchMock.mockResolvedValue(answer('<h1>Bad gateway</h1>', 502));
    expect(authErrorCode(await failure())).toBe('UNAVAILABLE');

    fetchMock.mockResolvedValue(answer('<h1>Welcome to the hotel</h1>'));
    expect(authErrorCode(await failure())).toBe('UNAVAILABLE');
  });

  it('is unavailable for anything that was not a call at all', () => {
    expect(authErrorCode(new Error('bug'))).toBe('UNAVAILABLE');
  });
});
