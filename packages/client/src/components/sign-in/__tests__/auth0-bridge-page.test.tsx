import { act, type ReactNode } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError } from '../../../lib/auth-api.js';
import { keepReturnTo } from '../../../lib/return-to.js';
import { ROUTES } from '../../../router/routes.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { Auth0BridgePage } from '../auth0-bridge-page.js';

const { auth0, provider, tradeAuth0Token } = vi.hoisted(() => {
  vi.stubEnv('VITE_AUTH_SESSIONS', '1');
  return {
    auth0: {
      isLoading: false,
      error: undefined as Error | undefined,
      loginWithRedirect: vi.fn(),
      getAccessTokenSilently: vi.fn(),
      logout: vi.fn(),
    },
    provider: vi.fn(),
    tradeAuth0Token: vi.fn(),
  };
});

vi.mock('@auth0/auth0-react', () => ({
  Auth0Provider: ({ children, ...options }: { children: ReactNode }) => {
    provider(options);
    return children;
  },
  useAuth0: () => auth0,
}));
vi.mock('../../../lib/auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  tradeAuth0Token,
}));

const goTo = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  auth0.error = undefined;
  auth0.loginWithRedirect.mockResolvedValue(undefined);
  auth0.getAccessTokenSilently.mockResolvedValue('auth0-token');
  auth0.logout.mockResolvedValue(undefined);
  vi.spyOn(window.location, 'assign').mockImplementation(address => goTo(String(address)));
  vi.spyOn(window.location, 'replace').mockImplementation(address => goTo(String(address)));
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

afterAll(() => {
  vi.unstubAllEnvs();
});

async function open(search = ''): Promise<void> {
  window.history.replaceState(null, '', ROUTES.AUTH_CALLBACK + search);
  renderWithRouter(<Auth0BridgePage />);
  await act(async () => {});
}

describe('on the way to Auth0', () => {
  it('leaves at once, and always has it ask who it is', async () => {
    await open();

    expect(auth0.loginWithRedirect).toHaveBeenCalledOnce();
    expect(provider).toHaveBeenCalledWith(
      expect.objectContaining({
        cacheLocation: 'memory',
        authorizationParams: expect.objectContaining({
          prompt: 'login',
          redirect_uri: `${window.location.origin}${ROUTES.AUTH_CALLBACK}`,
        }),
      }),
    );
    expect(tradeAuth0Token).not.toHaveBeenCalled();
  });

  it('goes back to the other ways in when Auth0 cannot be reached', async () => {
    auth0.loginWithRedirect.mockRejectedValue(new Error('offline'));

    await open();

    expect(goTo).toHaveBeenCalledExactlyOnceWith('/login?error=AUTH0_FAILED');
  });
});

describe('on the way back', () => {
  it("trades Auth0's token for a session, forgets it and opens the app", async () => {
    keepReturnTo('/reports/vat');
    tradeAuth0Token.mockResolvedValue({ status: 'SIGNED_IN', returnTo: '/reports/vat' });

    await open('?code=abc&state=xyz');

    expect(auth0.loginWithRedirect).not.toHaveBeenCalled();
    expect(tradeAuth0Token).toHaveBeenCalledExactlyOnceWith({
      token: 'auth0-token',
      returnTo: '/reports/vat',
    });
    // Without a visit to Auth0, which would end the person's login there.
    expect(auth0.logout).toHaveBeenCalledExactlyOnceWith({ openUrl: false });
    expect(goTo).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('says where a link went when nobody used that login here before', async () => {
    keepReturnTo('/reports/vat');
    tradeAuth0Token.mockResolvedValue({ status: 'CONFIRM_EMAIL', email: 'dana+1@example.com' });

    await open('?code=abc&state=xyz');

    expect(goTo).toHaveBeenCalledExactlyOnceWith('/login#confirm=dana%2B1%40example.com');
    expect(auth0.logout).toHaveBeenCalledExactlyOnceWith({ openUrl: false });
  });

  it('says why the server did not take the login', async () => {
    tradeAuth0Token.mockRejectedValue(new AuthApiError('EMAIL_UNVERIFIED'));

    await open('?code=abc&state=xyz');

    expect(goTo).toHaveBeenCalledExactlyOnceWith('/login?error=EMAIL_UNVERIFIED');
  });

  it('says so when Auth0 refused', async () => {
    auth0.error = new Error('access_denied');

    await open('?error=access_denied&state=xyz');

    expect(tradeAuth0Token).not.toHaveBeenCalled();
    expect(goTo).toHaveBeenCalledExactlyOnceWith('/login?error=AUTH0_FAILED');
  });
});
