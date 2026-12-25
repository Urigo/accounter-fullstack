// @vitest-environment happy-dom

import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '../../../router/routes.js';
import { WelcomePage } from '../welcome.js';

const {
  useAuth0Mock,
  useViewerMock,
  useLogoutMock,
  claimInvitationMock,
  refreshViewerMock,
  requestWorkspaceMock,
} = vi.hoisted(() => ({
  useAuth0Mock: vi.fn(),
  useViewerMock: vi.fn(),
  useLogoutMock: vi.fn(),
  claimInvitationMock: vi.fn(),
  refreshViewerMock: vi.fn(),
  requestWorkspaceMock: vi.fn(),
}));

vi.mock('@auth0/auth0-react', () => ({
  useAuth0: useAuth0Mock,
}));

vi.mock('../../../hooks/use-viewer.js', () => ({
  useViewer: useViewerMock,
}));

vi.mock('../../../hooks/use-logout.js', () => ({
  useLogout: useLogoutMock,
}));

vi.mock('../../../hooks/use-claim-invitation.js', () => ({
  useClaimInvitation: () => ({
    fetching: false,
    error: undefined,
    claimInvitation: claimInvitationMock,
  }),
}));

vi.mock('../../../hooks/use-request-workspace.js', () => ({
  useRequestWorkspace: () => ({
    fetching: false,
    error: undefined,
    requestWorkspace: requestWorkspaceMock,
  }),
}));

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE_REQUEST = {
  id: 'request-1',
  email: 'new@example.com',
  companyName: 'Example Ltd.',
  companyNumber: '515555555',
  banks: 'Bank Hapoalim, Isracard',
  accountant: null,
  note: null,
  status: 'PENDING',
  declineReason: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  businessId: null,
};

/** Sets a React-controlled field's value the way typing would. */
function typeInto(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

async function settle(): Promise<void> {
  // react-hook-form validates and submits asynchronously.
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

async function renderWelcome(
  viewerState: Record<string, unknown>,
  authState = { isAuthenticated: true, isLoading: false },
) {
  useAuth0Mock.mockReturnValue(authState);
  useViewerMock.mockReturnValue({ refreshViewer: refreshViewerMock, ...viewerState });
  useLogoutMock.mockReturnValue(vi.fn());

  const router = createMemoryRouter(
    [
      { path: ROUTES.WELCOME, element: React.createElement(WelcomePage) },
      { path: ROUTES.APP_HOME, element: React.createElement('div', null, 'Home Page') },
      { path: ROUTES.LOGIN, element: React.createElement('div', null, 'Login Page') },
    ],
    { initialEntries: [ROUTES.WELCOME] },
  );

  const container = document.createElement('div');
  document.body.append(container);

  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(React.createElement(RouterProvider, { router }));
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

  return { html, container, router, cleanup };
}

describe('WelcomePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('explains the invitation-only model when the user has no workspace', async () => {
    const { html, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        pendingInvitations: [],
      },
    });

    expect(html).toContain('No workspace yet');
    expect(html).toContain('invitation-only');
    await cleanup();
  });

  it('gives someone with no invitation a form that asks for a workspace', async () => {
    requestWorkspaceMock.mockResolvedValue(WORKSPACE_REQUEST);
    const { container, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        pendingInvitations: [],
        workspaceRequest: null,
      },
    });

    // Everyone who lands here is told what to do.
    expect(container.textContent).toContain('Someone invited you');
    expect(container.textContent).toContain('You used Accounter before');
    expect(container.textContent).toContain('You want Accounter for your company');
    // The request is sent from here, not by email, and never asks for an address.
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(container.querySelector('input[type="email"]')).toBeNull();

    await act(async () => {
      for (const [name, value] of Object.entries({
        companyName: 'Example Ltd.',
        companyNumber: '515555555',
        banks: 'Bank Hapoalim, Isracard',
      })) {
        typeInto(container.querySelector<HTMLInputElement>(`[name="${name}"]`)!, value);
      }
      await settle();
    });
    await act(async () => {
      container
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await settle();
    });

    expect(requestWorkspaceMock).toHaveBeenCalledWith({
      companyName: 'Example Ltd.',
      companyNumber: '515555555',
      banks: 'Bank Hapoalim, Isracard',
      accountant: null,
      note: null,
    });
    // What the server stored shows at once, with no second viewer query.
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('Request received');
    expect(refreshViewerMock).not.toHaveBeenCalled();
    await cleanup();
  });

  it('shows a request the viewer already sent as received', async () => {
    const { container, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        pendingInvitations: [],
        workspaceRequest: WORKSPACE_REQUEST,
      },
    });

    expect(container.textContent).toContain('No workspace yet');
    expect(container.textContent).toContain('Request received');
    expect(container.textContent).toContain('Example Ltd.');
    expect(container.querySelector('form')).toBeNull();
    await cleanup();
  });

  it('shows the reason a request was declined, and the form to send it again', async () => {
    const { container, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        pendingInvitations: [],
        workspaceRequest: {
          ...WORKSPACE_REQUEST,
          status: 'DECLINED',
          declineReason: 'The company number does not match the registry.',
        },
      },
    });

    expect(container.textContent).toContain('Your request for Example Ltd. was declined');
    expect(container.textContent).toContain('The company number does not match the registry.');
    expect(container.querySelector<HTMLInputElement>('[name="companyName"]')?.value).toBe(
      'Example Ltd.',
    );
    await cleanup();
  });

  it('tells an approved requester that the waiting invitation answers their request', async () => {
    const { container, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        hasPendingInvitation: true,
        pendingInvitations: [
          {
            id: 'inv-1',
            businessId: 'biz-1',
            businessName: 'Example Ltd.',
            roleId: 'business_owner',
            expiresAt: '2030-01-01T00:00:00.000Z',
          },
        ],
        workspaceRequest: { ...WORKSPACE_REQUEST, status: 'APPROVED', businessId: 'biz-1' },
      },
    });

    expect(container.textContent).toContain("You've been invited");
    expect(
      container.querySelector('[data-testid="workspace-request-approved-invitation"]')?.textContent,
    ).toBe('Your request for Example Ltd. was approved.');
    expect([...container.querySelectorAll('button')].map(b => b.textContent)).toContain('Accept');
    await cleanup();
  });

  it('does not credit an unrelated invitation to the approved request', async () => {
    const { container, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        pendingInvitations: [
          {
            id: 'inv-2',
            businessId: 'biz-other',
            businessName: 'Another Ltd.',
            roleId: 'accountant',
            expiresAt: '2030-01-01T00:00:00.000Z',
          },
        ],
        workspaceRequest: { ...WORKSPACE_REQUEST, status: 'APPROVED', businessId: 'biz-1' },
      },
    });

    expect(
      container.querySelector('[data-testid="workspace-request-approved-invitation"]'),
    ).toBeNull();
    await cleanup();
  });

  it('asks the server again on Check again, dropping what this screen sent', async () => {
    requestWorkspaceMock.mockResolvedValue(WORKSPACE_REQUEST);
    const { container, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        pendingInvitations: [],
        workspaceRequest: WORKSPACE_REQUEST,
      },
    });

    const checkAgain = [...container.querySelectorAll('button')].find(
      button => button.textContent === 'Check again',
    );
    await act(async () => {
      checkAgain?.click();
      await settle();
    });

    expect(refreshViewerMock).toHaveBeenCalledOnce();
    await cleanup();
  });

  it('offers no workspace request while an invitation is waiting', async () => {
    const { container, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        pendingInvitations: [{ id: 'inv-1', businessName: 'Acme Ltd', roleId: 'accountant' }],
      },
    });

    expect(container.textContent).not.toContain('You want Accounter for your company');
    expect(container.querySelector('form')).toBeNull();
    await cleanup();
  });

  it('asks an unverified user to verify their email', async () => {
    const { html, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: false,
        status: 'EMAIL_UNVERIFIED',
        pendingInvitations: [],
      },
    });

    expect(html).toContain('Verify your email');
    // The server refuses a request from an unverified address, so the form is not offered.
    expect(html).not.toContain('You want Accounter for your company');
    await cleanup();
  });

  it('sends no one after a verification link that has no address to go to', async () => {
    const { html, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: { email: null, emailVerified: false, status: 'EMAIL_UNVERIFIED' },
    });

    expect(html).toContain('This login has no email address');
    expect(html).toContain('sign in with your email address');
    expect(html).not.toContain('We sent a verification link');
    await cleanup();
  });

  it.each(['EMAIL_UNVERIFIED', 'NO_WORKSPACE'])(
    'sends a %s user with a pending invitation to their invitation link',
    async status => {
      const { html, cleanup } = await renderWelcome({
        fetching: false,
        error: undefined,
        viewer: {
          email: 'invitee@example.com',
          emailVerified: status !== 'EMAIL_UNVERIFIED',
          status,
          hasPendingInvitation: true,
        },
      });

      expect(html).toContain('Open your invitation link');
      expect(html).not.toContain('Verify your email');
      expect(html).not.toContain('We sent a verification link');
      await cleanup();
    },
  );

  it('reports an unknown state instead of "no workspace" when the query fails', async () => {
    const { html, cleanup } = await renderWelcome({
      fetching: false,
      error: new Error('network down'),
      viewer: null,
    });

    expect(html).toContain('Could not check your account');
    expect(html).not.toContain('No workspace yet');
    await cleanup();
  });

  it('sends an unauthenticated visitor to login without querying the viewer', async () => {
    // /welcome is a public route, so it can be opened with no session at all.
    const { router, cleanup } = await renderWelcome(
      { fetching: false, error: undefined, viewer: null },
      { isAuthenticated: false, isLoading: false },
    );

    expect(useViewerMock).toHaveBeenCalledWith({ pause: true });
    expect(router.state.location.pathname).toBe(ROUTES.LOGIN);
    await cleanup();
  });

  it('holds the viewer query until Auth0 has resolved', async () => {
    // Asking before the token is attached would answer "no workspace" for a
    // perfectly good account.
    const { cleanup } = await renderWelcome(
      { fetching: false, error: undefined, viewer: null },
      { isAuthenticated: false, isLoading: true },
    );

    expect(useViewerMock).toHaveBeenCalledWith({ pause: true });
    await cleanup();
  });

  it('offers a waiting invitation instead of the dead-end copy', async () => {
    const { html, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        // The server sets both for a verified invitee: the list wins, since it can
        // be accepted here and does not need the link.
        hasPendingInvitation: true,
        pendingInvitations: [
          {
            id: 'inv-1',
            businessId: 'biz-1',
            businessName: 'Acme Ltd',
            roleId: 'employee',
            expiresAt: '2030-01-01T00:00:00.000Z',
          },
        ],
      },
    });

    expect(html).toContain("You've been invited");
    expect(html).toContain('Acme Ltd');
    expect(html).toContain('Accept');
    expect(html).not.toContain('invitation-only');
    expect(html).not.toContain('Open your invitation link');
    await cleanup();
  });

  it('claims the invitation and returns to the app', async () => {
    claimInvitationMock.mockResolvedValue({ success: true, businessId: 'biz-1' });

    const { container, router, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'new@example.com',
        emailVerified: true,
        status: 'NO_WORKSPACE',
        pendingInvitations: [
          {
            id: 'inv-1',
            businessId: 'biz-1',
            businessName: 'Acme Ltd',
            roleId: 'employee',
            expiresAt: '2030-01-01T00:00:00.000Z',
          },
        ],
      },
    });

    const acceptButton = [...container.querySelectorAll('button')].find(
      button => button.textContent === 'Accept',
    );
    await act(async () => {
      acceptButton?.click();
      await Promise.resolve();
    });

    expect(claimInvitationMock).toHaveBeenCalledWith('inv-1');
    // The stale NO_WORKSPACE answer must not outlive the navigation.
    expect(refreshViewerMock).toHaveBeenCalled();
    expect(router.state.location.pathname).toBe(ROUTES.APP_HOME);
    await cleanup();
  });

  it('returns an active viewer to the app', async () => {
    const { router, cleanup } = await renderWelcome({
      fetching: false,
      error: undefined,
      viewer: {
        email: 'member@example.com',
        emailVerified: true,
        status: 'ACTIVE',
        pendingInvitations: [],
      },
    });

    expect(router.state.location.pathname).toBe(ROUTES.APP_HOME);
    await cleanup();
  });
});
