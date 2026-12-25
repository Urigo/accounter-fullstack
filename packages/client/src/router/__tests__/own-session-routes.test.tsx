import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchRoutes, Route, Routes, type RouteObject } from 'react-router';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { ROUTES } from '../routes.js';

/**
 * Which pages there are, and who gets to see them, with Accounter's own sessions. What the guards
 * do with Auth0 is in `components/__tests__/protected-route.test.ts` and `landing-route.test.ts`.
 */

vi.mock('../../hooks/use-viewer.js', () => ({
  useSessionViewer: () => ({
    fetching: false,
    error: undefined,
    viewer: { email: 'dana@example.com', emailVerified: true, status: 'ACTIVE' },
  }),
  useViewer: () => ({ fetching: false, error: undefined, viewer: null }),
}));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function buildWith(mode: 'sessions' | 'auth0' | 'dev'): void {
  vi.stubEnv('VITE_AUTH_SESSIONS', mode === 'sessions' ? '1' : '');
  vi.stubEnv('VITE_DEV_AUTH', mode === 'dev' ? '1' : '');
}

describe('the pages of each kind of build', () => {
  /** The path of the route an address leads to; `*` is the page that says there is none. */
  async function routeOf(address: string): Promise<string | undefined> {
    const { routes } = await import('../config.js');
    return matchRoutes(routes as RouteObject[], address)?.at(-1)?.route.path;
  }

  it.each([
    [ROUTES.SIGN_IN_EMAIL, { sessions: true, auth0: false, dev: false }],
    [ROUTES.SIGNED_IN, { sessions: true, auth0: false, dev: false }],
    [ROUTES.CONNECT('some-request'), { sessions: true, auth0: false, dev: false }],
    // What is on it is Auth0's to manage where Auth0 signs people in.
    [ROUTES.ACCOUNT, { sessions: true, auth0: false, dev: true }],
  ])('has %s only where it means something', async (address, expected) => {
    for (const mode of ['sessions', 'auth0', 'dev'] as const) {
      vi.resetModules();
      buildWith(mode);
      expect((await routeOf(address)) !== '*', mode).toBe(expected[mode]);
    }
  });
});

describe('the guards', () => {
  /** Opens an address of a build with sessions, as somebody or as nobody. */
  async function open(address: string, person: string | null): Promise<string | null> {
    buildWith('sessions');
    if (person) {
      localStorage.setItem('accounter:session', JSON.stringify({ email: person }));
    }
    const { LandingRoute, ProtectedRoute, PublicOnlyGuard } = await import(
      '../guards/auth-guards.js'
    );
    const { container } = renderWithRouter(
      <Routes>
        <Route
          path={ROUTES.HOME}
          element={
            <LandingRoute>
              <p>Landing</p>
            </LandingRoute>
          }
        />
        <Route
          path={ROUTES.LOGIN}
          element={
            <PublicOnlyGuard>
              <p>Sign in</p>
            </PublicOnlyGuard>
          }
        />
        <Route
          path={ROUTES.APP_HOME}
          element={
            <ProtectedRoute>
              <p>Charges</p>
            </ProtectedRoute>
          }
        />
      </Routes>,
      { initialEntries: [address] },
    );
    return container.textContent;
  }

  it('open the app to somebody, and the sign-in screen to nobody', async () => {
    await expect(open(ROUTES.APP_HOME, 'dana@example.com')).resolves.toBe('Charges');
    localStorage.clear();
    vi.resetModules();
    await expect(open(ROUTES.APP_HOME, null)).resolves.toBe('Sign in');
  });

  it('show the landing page to nobody, and take somebody straight to the app', async () => {
    await expect(open(ROUTES.HOME, null)).resolves.toBe('Landing');
    vi.resetModules();
    await expect(open(ROUTES.HOME, 'dana@example.com')).resolves.toBe('Charges');
  });

  it.each([
    ['/login', 'Charges'],
    // Asked to sign in again, for a change that needs it.
    ['/login?reauth=1&returnTo=%2Faccount', 'Sign in'],
    // Adding a Google login whose address must be confirmed first.
    ['/login#confirm=dana%40example.com', 'Sign in'],
  ])('let somebody signed in see %s: %s', async (address, page) => {
    await expect(open(address, 'dana@example.com')).resolves.toBe(page);
  });
});
