// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext } from '../../providers/user-context.js';
import { ProtectedRoute } from '../../router/guards/auth-guards.js';
import { ROUTES } from '../../router/routes.js';

const { session, useSessionViewerMock, useViewerMock, refreshUserContextMock } = vi.hoisted(() => ({
  session: { opensSignedIn: true },
  useSessionViewerMock: vi.fn(),
  useViewerMock: vi.fn(),
  refreshUserContextMock: vi.fn<() => Promise<void>>(),
}));

vi.mock('../../lib/cookie-session.js', () => ({
  get opensSignedIn() {
    return session.opensSignedIn;
  },
}));

// ProtectedRoute composes OnboardingGuard, which reads `viewer` from the boot request
// (`useSessionViewer`) and, when that answer is not active, once more from the server
// (`useViewer`). Stubbing both hooks keeps these cases about the guards' decisions alone.
vi.mock('../../hooks/use-viewer.js', () => ({
  useSessionViewer: useSessionViewerMock,
  useViewer: useViewerMock,
}));

const ACTIVE_VIEWER = {
  fetching: false,
  error: undefined,
  viewer: { email: 'member@example.com', emailVerified: true, status: 'ACTIVE' },
};

type ViewerState = typeof ACTIVE_VIEWER | Record<string, unknown>;

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * `sessionState` is what the boot request said, and `freshState` what the server says when the
 * guard reads `viewer` again. They are the same unless a case is about the two disagreeing.
 */
async function renderProtectedPath(
  pathname: string,
  sessionState: ViewerState = ACTIVE_VIEWER,
  freshState: ViewerState = sessionState,
) {
  useSessionViewerMock.mockReturnValue(sessionState);
  useViewerMock.mockReturnValue(freshState);

  const router = createMemoryRouter(
    [
      {
        path: ROUTES.LOGIN,
        element: React.createElement('div', null, 'Login Page'),
      },
      {
        path: ROUTES.WELCOME,
        element: React.createElement('div', null, 'Welcome Page'),
      },
      {
        path: ROUTES.WELCOME_ACCOUNT,
        element: React.createElement('div', null, 'Account Page'),
      },
      ...[ROUTES.CHARGES.ROOT, ROUTES.ACCOUNT].map(path => ({
        path,
        element: React.createElement(
          ProtectedRoute,
          null,
          React.createElement('div', null, 'Charges Page'),
        ),
      })),
    ],
    { initialEntries: [pathname] },
  );

  const container = document.createElement('div');
  document.body.append(container);

  refreshUserContextMock.mockResolvedValue(undefined);

  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(
      // The provider's part the guard uses: a way to have the boot request read again.
      React.createElement(
        UserContext.Provider,
        {
          value: {
            userContext: null,
            setUserContext: () => {},
            refreshUserContext: refreshUserContextMock,
          },
        },
        React.createElement(RouterProvider, { router }),
      ),
    );
    await Promise.resolve();
  });

  const html = container.innerHTML;

  const cleanup = async () => {
    await act(async () => {
      root?.unmount();
      await Promise.resolve();
    });
    container.remove();
  };

  return { html, router, cleanup };
}

describe('ProtectedRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.opensSignedIn = true;
  });

  it('sends nobody to the sign-in screen, which knows the page they asked for', async () => {
    session.opensSignedIn = false;
    const { router, cleanup } = await renderProtectedPath(`${ROUTES.CHARGES.ROOT}?page=2`);

    expect(router.state.location.pathname).toBe(ROUTES.LOGIN);
    expect(router.state.location.state).toEqual({ returnTo: `${ROUTES.CHARGES.ROOT}?page=2` });
    await cleanup();
  });

  it('shows the page to somebody signed in', async () => {
    const { html, router, cleanup } = await renderProtectedPath(ROUTES.CHARGES.ROOT);

    expect(router.state.location.pathname).toBe(ROUTES.CHARGES.ROOT);
    expect(html).toContain('Charges Page');
    await cleanup();
  });
});

describe('OnboardingGuard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects an authenticated user with no workspace to /welcome', async () => {
    const { router, cleanup } = await renderProtectedPath(ROUTES.CHARGES.ROOT, {
      fetching: false,
      error: undefined,
      viewer: { email: 'new@example.com', emailVerified: true, status: 'NO_WORKSPACE' },
    });

    expect(router.state.location.pathname).toBe(ROUTES.WELCOME);
    await cleanup();
  });

  it('redirects a user without an email address to /welcome', async () => {
    const { router, cleanup } = await renderProtectedPath(ROUTES.CHARGES.ROOT, {
      fetching: false,
      error: undefined,
      viewer: { email: null, emailVerified: false, status: 'EMAIL_UNVERIFIED' },
    });

    expect(router.state.location.pathname).toBe(ROUTES.WELCOME);
    await cleanup();
  });

  it('keeps their account within reach of a user with no workspace', async () => {
    const { router, cleanup } = await renderProtectedPath(`${ROUTES.ACCOUNT}?error=METHOD_IN_USE`, {
      fetching: false,
      error: undefined,
      viewer: { email: 'new@example.com', emailVerified: true, status: 'NO_WORKSPACE' },
    });

    expect(router.state.location).toMatchObject({
      pathname: ROUTES.WELCOME_ACCOUNT,
      // Why something was refused, on the way back from Google.
      search: '?error=METHOD_IN_USE',
    });
    await cleanup();
  });

  it('holds the app shell back while the boot request is in flight', async () => {
    const { html, cleanup } = await renderProtectedPath(ROUTES.CHARGES.ROOT, {
      fetching: true,
      error: undefined,
      viewer: null,
    });

    expect(html).not.toContain('Charges Page');
    await cleanup();
  });

  it('renders the app on a boot request error rather than trapping the user', async () => {
    const { html, router, cleanup } = await renderProtectedPath(
      ROUTES.CHARGES.ROOT,
      {
        fetching: false,
        error: new Error('network down'),
        viewer: null,
      },
    );

    expect(router.state.location.pathname).toBe(ROUTES.CHARGES.ROOT);
    expect(html).toContain('Charges Page');
    await cleanup();
  });

  describe('reading the viewer again', () => {
    const noWorkspace = {
      fetching: false,
      error: undefined,
      viewer: { email: 'new@example.com', emailVerified: true, status: 'NO_WORKSPACE' },
    };

    it('sends no request of its own for an active session', async () => {
      const { html, cleanup } = await renderProtectedPath(ROUTES.CHARGES.ROOT);

      expect(html).toContain('Charges Page');
      expect(useViewerMock).toHaveBeenCalledWith({ pause: true });
      expect(useViewerMock).not.toHaveBeenCalledWith({ pause: false });
      await cleanup();
    });

    it('sends none while the boot request is in flight, or after it failed', async () => {
      for (const sessionState of [
        { fetching: true, error: undefined, viewer: null },
        { fetching: false, error: new Error('network down'), viewer: null },
      ]) {
        vi.clearAllMocks();
        const { cleanup } = await renderProtectedPath(
          ROUTES.CHARGES.ROOT,
          sessionState,
        );

        expect(useViewerMock).toHaveBeenCalledWith({ pause: true });
        expect(useViewerMock).not.toHaveBeenCalledWith({ pause: false });
        await cleanup();
      }
    });

    it('reads a session that is not active again before redirecting', async () => {
      const { router, cleanup } = await renderProtectedPath(
        ROUTES.CHARGES.ROOT,
        noWorkspace,
      );

      expect(useViewerMock).toHaveBeenCalledWith({ pause: false });
      expect(router.state.location.pathname).toBe(ROUTES.WELCOME);
      await cleanup();
    });

    it('lets the user in when the fresh read says active, as after accepting an invitation', async () => {
      // The boot request answered before the invitation was accepted, and is not sent again.
      const { html, router, cleanup } = await renderProtectedPath(
        ROUTES.CHARGES.ROOT,
        noWorkspace,
        ACTIVE_VIEWER,
      );

      expect(router.state.location.pathname).toBe(ROUTES.CHARGES.ROOT);
      expect(html).toContain('Charges Page');
      await cleanup();
    });

    it('has the boot request read again when the fresh read says active: its user context is as out of date', async () => {
      const { cleanup } = await renderProtectedPath(
        ROUTES.CHARGES.ROOT,
        noWorkspace,
        ACTIVE_VIEWER,
      );

      expect(refreshUserContextMock).toHaveBeenCalledTimes(1);
      await cleanup();
    });

    it('leaves the boot request alone when the two reads agree, or the fresh one has no answer', async () => {
      for (const freshState of [
        noWorkspace,
        { fetching: true, error: undefined, viewer: null },
        { fetching: false, error: new Error('network down'), viewer: null },
      ]) {
        vi.clearAllMocks();
        const { cleanup } = await renderProtectedPath(
          ROUTES.CHARGES.ROOT,
          noWorkspace,
          freshState,
        );

        expect(refreshUserContextMock).not.toHaveBeenCalled();
        await cleanup();
      }

      // An active session needs no second read, and so nothing can disagree with it.
      vi.clearAllMocks();
      const { cleanup } = await renderProtectedPath(ROUTES.CHARGES.ROOT);
      expect(refreshUserContextMock).not.toHaveBeenCalled();
      await cleanup();
    });

    it('holds the app shell back, without redirecting, while the fresh read is in flight', async () => {
      const { html, router, cleanup } = await renderProtectedPath(
        ROUTES.CHARGES.ROOT,
        noWorkspace,
        { fetching: true, error: undefined, viewer: null },
      );

      expect(router.state.location.pathname).toBe(ROUTES.CHARGES.ROOT);
      expect(html).not.toContain('Charges Page');
      await cleanup();
    });

    it('renders the app when the fresh read fails rather than trapping the user', async () => {
      const { html, router, cleanup } = await renderProtectedPath(
        ROUTES.CHARGES.ROOT,
        noWorkspace,
        { fetching: false, error: new Error('network down'), viewer: null },
      );

      expect(router.state.location.pathname).toBe(ROUTES.CHARGES.ROOT);
      expect(html).toContain('Charges Page');
      await cleanup();
    });
  });
});
