import { parse } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '../../router/routes.js';

/**
 * What the app sends the API, and what it does when the session is refused, with Accounter's own
 * sessions. `src/__tests__/urql-client.test.ts` has the same for Auth0's tokens.
 */

const DANA = { email: 'dana@example.com' };
// Parsed rather than tagged: `yarn graphql:validate` checks every tagged document in the client.
const QUERY = parse('query Something { a }');

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const assign = vi.fn<(address: string) => void>();

const answer = (body: object): Response =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const refused = (code: string): Response =>
  answer({ data: null, errors: [{ message: 'no', extensions: { code } }] });

/** Loads a page of the app at an address, in a browser where somebody has signed in or nobody. */
async function openPage({ address = '/charges?page=2#row', person = DANA as object | null } = {}) {
  window.history.replaceState(null, '', address);
  if (person) {
    localStorage.setItem('accounter:session', JSON.stringify(person));
  }
  vi.resetModules();
  const urql = await import('../urql.js');
  const session = await import('../../lib/cookie-session.js');
  const { setReauthHandler } = await import('../../lib/reauth-coordinator.js');
  return { ...urql, ...session, setReauthHandler };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VITE_AUTH_SESSIONS', '1');
  vi.stubEnv('VITE_GRAPHQL_URL', 'https://api.example.test/graphql');
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('a request to the API', () => {
  it('is sent with the session cookie and the business scope, and with no token', async () => {
    fetchMock.mockResolvedValue(answer({ data: { a: 1 } }));
    const page = await openPage();
    page.setBusinessScope(['business-1']);

    await page.getUrqlClient().query(QUERY, {}).toPromise();

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example.test/graphql');
    expect(init.credentials).toBe('include');
    const headers = new Headers(init.headers);
    expect(headers.get('x-business-scope')).toBe('business-1');
    expect(headers.has('authorization')).toBe(false);
  });

  it('keeps the cookie when it names another business', async () => {
    fetchMock.mockResolvedValue(answer({ data: { a: 1 } }));
    const page = await openPage();

    await page
      .getUrqlClient()
      .query(QUERY, {}, page.operationContextForBusiness('business-2'))
      .toPromise();

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('x-business-scope')).toBe('business-2');
  });

  it('is the same for Relay, which asks for the headers', async () => {
    const page = await openPage();
    page.setBusinessScope(['business-1']);

    await expect(page.getAuthHeaders()).resolves.toEqual({ 'x-business-scope': 'business-1' });
  });

  it('is not sent ahead of the page for nobody', async () => {
    await expect((await openPage()).canSendAuthenticatedRequests()).resolves.toBe(true);
    localStorage.clear();
    await expect((await openPage({ person: null })).canSendAuthenticatedRequests()).resolves.toBe(
      false,
    );
  });
});

describe('a session the server refuses', () => {
  it('sends a page that showed nothing yet to sign in, and back to it afterwards', async () => {
    const page = await openPage();

    await page.refreshAuth();

    expect(assign).toHaveBeenCalledExactlyOnceWith(
      `${ROUTES.LOGIN}?returnTo=%2Fcharges%3Fpage%3D2%23row&reauth=1`,
    );
    expect(page.notedPerson()).toBeNull();
  });

  it("is asked for over a page with somebody's data, which stays as it is", async () => {
    const page = await openPage();
    page.confirmSession(DANA);
    const ask = vi.fn(async () => 'authenticated' as const);
    page.setReauthHandler(ask);

    await Promise.all([page.refreshAuth(), page.refreshAuth()]);

    expect(ask).toHaveBeenCalledOnce();
    expect(assign).not.toHaveBeenCalled();
  });

  it('leaves for the sign-in screen when the person does not sign in there', async () => {
    const page = await openPage();
    page.confirmSession(DANA);
    page.setReauthHandler(async () => 'redirect');

    await page.refreshAuth();

    expect(assign).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\/login\?.*reauth=1/));
  });

  it('says that the browser did not keep it, when that comes right after signing in', async () => {
    const before = await openPage({ address: ROUTES.LOGIN, person: null });
    before.noteArriving();
    const page = await openPage({ address: '/charges', person: null });

    await page.refreshAuth();

    expect(assign).toHaveBeenCalledExactlyOnceWith(
      `${ROUTES.LOGIN}?returnTo=%2Fcharges&error=SESSION_NOT_KEPT`,
    );
  });

  it.each([ROUTES.LOGIN, ROUTES.SIGN_IN_EMAIL])('does not leave %s', async address => {
    const page = await openPage({ address });

    await page.refreshAuth();

    expect(assign).not.toHaveBeenCalled();
  });

  it('is found out from the answer to a query, which is sent again after signing in', async () => {
    fetchMock.mockResolvedValueOnce(refused('UNAUTHENTICATED'));
    fetchMock.mockResolvedValueOnce(answer({ data: { a: 1 } }));
    const page = await openPage();
    page.confirmSession(DANA);
    page.setReauthHandler(async () => 'authenticated');

    const { data } = await page.getUrqlClient().query(QUERY, {}).toPromise();

    expect(data).toEqual({ a: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(['AUTH_UNAVAILABLE', 'FORBIDDEN', 'ONBOARDING_REQUIRED'])(
    'is not what %s says: the person stays signed in',
    async code => {
      fetchMock.mockResolvedValue(refused(code));
      const page = await openPage();
      page.confirmSession(DANA);
      const ask = vi.fn(async () => 'authenticated' as const);
      page.setReauthHandler(ask);

      const { error } = await page.getUrqlClient().query(QUERY, {}).toPromise();

      expect(error?.graphQLErrors[0]?.extensions.code).toBe(code);
      expect(ask).not.toHaveBeenCalled();
      expect(page.notedPerson()).toEqual(DANA);
      expect(assign).not.toHaveBeenCalledWith(expect.stringContaining(ROUTES.LOGIN));
    },
  );
});
