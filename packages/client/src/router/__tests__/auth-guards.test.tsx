import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { ROUTES } from '../routes.js';

/**
 * Who gets to see which page. What the app does with somebody who is in no business is in
 * `components/__tests__/protected-route.test.ts`.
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
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Loads the app at an address, as somebody or as nobody. */
async function open(address: string, person: string | null): Promise<string | null> {
  if (person) {
    localStorage.setItem('accounter:session', JSON.stringify({ email: person }));
  }
  // Whether a page opens as somebody's is settled as its code loads.
  vi.resetModules();
  const { LandingRoute, ProtectedRoute, PublicOnlyGuard } = await import('../guards/auth-guards.js');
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

it('opens the app to somebody, and the sign-in screen to nobody', async () => {
  await expect(open(ROUTES.APP_HOME, null)).resolves.toBe('Sign in');
  await expect(open(ROUTES.APP_HOME, 'dana@example.com')).resolves.toBe('Charges');
});

it('shows the landing page to nobody, and takes somebody straight to the app', async () => {
  await expect(open(ROUTES.HOME, null)).resolves.toBe('Landing');
  await expect(open(ROUTES.HOME, 'dana@example.com')).resolves.toBe('Charges');
});

it.each([
  ['/login', 'Charges'],
  // Asked to sign in again, for a change that needs it.
  ['/login?reauth=1&returnTo=%2Faccount', 'Sign in'],
  // Signing in again, to an account that also asks for a code.
  ['/login#second-step', 'Sign in'],
  // Adding a Google login whose address must be confirmed first.
  ['/login#confirm=dana%40example.com', 'Sign in'],
])('lets somebody signed in see %s: %s', async (address, page) => {
  await expect(open(address, 'dana@example.com')).resolves.toBe(page);
});

describe('under dev auth, where nobody signs in', () => {
  it('opens the app at once, and leaves the sign-in screen open to look at', async () => {
    vi.stubEnv('VITE_DEV_AUTH', '1');

    await expect(open(ROUTES.HOME, null)).resolves.toBe('Charges');
    await expect(open(ROUTES.APP_HOME, null)).resolves.toBe('Charges');
    await expect(open(ROUTES.LOGIN, null)).resolves.toBe('Sign in');
  });
});
