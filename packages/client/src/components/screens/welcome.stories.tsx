import { Route, Routes } from 'react-router';
import { CombinedError, Provider as UrqlProvider, type Client, type OperationResult } from 'urql';
import { fromValue, merge, never } from 'wonka';
import { Auth0Context, initialContext, type Auth0ContextInterface } from '@auth0/auth0-react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ROUTES } from '../../router/routes.js';
import { WelcomePage } from './welcome.js';

/**
 * `/welcome` is what an authenticated identity sees when it cannot use the app
 * yet. Which branch renders depends entirely on the `viewer` query, so each
 * story pins that answer with its own urql client rather than talking to a
 * server — the states below are otherwise awkward to reach on demand.
 */

type ViewerState = {
  email: string | null;
  emailVerified: boolean;
  status: 'ACTIVE' | 'EMAIL_UNVERIFIED' | 'NO_WORKSPACE';
  isSuperAdmin: boolean;
  hasPendingInvitation: boolean;
  pendingInvitations: Array<{
    id: string;
    businessId: string;
    businessName: string | null;
    roleId: string;
    expiresAt: string;
  }>;
  workspaceRequest: WorkspaceRequestState | null;
};

type WorkspaceRequestState = {
  id: string;
  email: string;
  companyName: string;
  companyNumber: string;
  banks: string;
  accountant: string | null;
  note: string | null;
  status: 'PENDING' | 'APPROVED' | 'DECLINED';
  declineReason: string | null;
  createdAt: string;
  businessId: string | null;
};

/**
 * A urql client that answers the `viewer` query with a fixed result. Nested
 * inside the global Provider from `.storybook/preview.tsx`, which explicitly
 * yields to a story's own client, so these states need no `yarn mock:server`.
 */
function makeViewerClient(
  viewer: ViewerState | null,
  options: { loading?: boolean; error?: CombinedError } = {},
): Client {
  // A failed request carries no data, so the error case must not also emit a
  // payload — otherwise the screen has an answer and never reaches its error branch.
  const result = (options.error
    ? { data: undefined, error: options.error, stale: false, hasNext: false }
    : { data: { viewer }, stale: false, hasNext: false }) as unknown as OperationResult;

  return {
    // `never` emits nothing, which keeps the hook in its fetching state.
    // Otherwise: emit the result and stay open, the way a real query source
    // does. A source that *completes* makes urql push a trailing
    // `{ fetching: false }`, and its state reducer keeps `data` across that but
    // resets `error` — which would make the failure story unreachable.
    executeQuery: () => (options.loading ? never : merge([fromValue(result), never])),
    executeMutation: () =>
      fromValue({
        data: { claimInvitation: { success: true, businessId: 'biz-1', roleId: 'employee' } },
        stale: false,
        hasNext: false,
      } as unknown as OperationResult),
    executeSubscription: () => never,
  } as unknown as Client;
}

const authenticated = {
  ...initialContext,
  isAuthenticated: true,
  isLoading: false,
  logout: async () => void 0,
} as unknown as Auth0ContextInterface;

const invitation = {
  id: 'inv-1',
  businessId: 'biz-1',
  businessName: 'Acme Ltd',
  roleId: 'employee',
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const workspaceRequest: WorkspaceRequestState = {
  id: 'request-1',
  email: 'new.user@example.com',
  companyName: 'Example Ltd.',
  companyNumber: '515555555',
  banks: 'Bank Hapoalim, Isracard, American Express',
  accountant: 'Dana Levi, dana@example.com',
  note: null,
  status: 'PENDING',
  declineReason: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  businessId: null,
};

/**
 * The screen under its own urql client and a signed-in Auth0 context.
 *
 * No `MemoryRouter` here: `.storybook/preview.tsx` provides the only Router —
 * react-router throws when one is nested inside another — so the entry point
 * comes from `parameters.router.initialEntries` on the meta below. The `Routes`
 * are what make the redirecting states legible rather than blank.
 */
function renderWelcome(
  viewer: ViewerState | null,
  options?: { loading?: boolean; error?: CombinedError },
) {
  return (
    <UrqlProvider value={makeViewerClient(viewer, options)}>
      <Auth0Context.Provider value={authenticated}>
        <Routes>
          <Route path={ROUTES.WELCOME} element={<WelcomePage />} />
          {/* An ACTIVE viewer is redirected away, so give the target a home. */}
          <Route
            path={ROUTES.APP_HOME}
            element={<div className="p-8">Redirected to the app</div>}
          />
          <Route path={ROUTES.LOGIN} element={<div className="p-8">Redirected to login</div>} />
        </Routes>
      </Auth0Context.Provider>
    </UrqlProvider>
  );
}

const meta = {
  title: 'Screens/Welcome',
  component: WelcomePage,
  parameters: {
    layout: 'fullscreen',
    router: { initialEntries: [ROUTES.WELCOME] },
  },
} satisfies Meta<typeof WelcomePage>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The dead end: a verified account with no membership and nothing waiting for
 * it. Accounter is invitation-only, so this explains the situation instead of
 * dropping the user on an empty dashboard, and has the form that asks for a
 * workspace. Sending the form goes through Relay to the server: run
 * `yarn mock:server` to see it answer.
 */
export const NoWorkspace: Story = {
  render: () =>
    renderWelcome({
      email: 'new.user@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
      workspaceRequest: null,
    }),
};

/** The request was sent and is waiting for an answer: what was sent, and a way to edit it. */
export const WorkspaceRequestReceived: Story = {
  render: () =>
    renderWelcome({
      email: 'new.user@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
      workspaceRequest,
    }),
};

/** The request was declined: the reason the super-admin gave, and the form to send it again. */
export const WorkspaceRequestDeclined: Story = {
  render: () =>
    renderWelcome({
      email: 'new.user@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
      workspaceRequest: {
        ...workspaceRequest,
        status: 'DECLINED',
        declineReason: 'The company number does not match the name in the companies registry.',
      },
    }),
};

/** The request was approved: its answer is the invitation to the business created for it. */
export const WorkspaceRequestApproved: Story = {
  render: () =>
    renderWelcome({
      email: 'new.user@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: true,
      pendingInvitations: [
        { ...invitation, businessName: 'Example Ltd.', roleId: 'business_owner' },
      ],
      workspaceRequest: { ...workspaceRequest, status: 'APPROVED', businessId: 'biz-1' },
    }),
};

/** Approved, but the invitation expired before it was accepted: nothing to accept, so write to us. */
export const WorkspaceRequestApprovedInvitationGone: Story = {
  render: () =>
    renderWelcome({
      email: 'new.user@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
      workspaceRequest: { ...workspaceRequest, status: 'APPROVED', businessId: 'biz-1' },
    }),
};

/** An unverified account with nothing waiting for its address. */
export const EmailUnverified: Story = {
  render: () =>
    renderWelcome({
      email: 'new.user@example.com',
      emailVerified: false,
      status: 'EMAIL_UNVERIFIED',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
      workspaceRequest: null,
    }),
};

/** A login we know no address of, so nothing can belong to it. */
export const NoEmailAddress: Story = {
  render: () =>
    renderWelcome({
      email: null,
      emailVerified: false,
      status: 'EMAIL_UNVERIFIED',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
      workspaceRequest: null,
    }),
};

/**
 * An invitation is waiting, but the address is unproven, so the server lists nothing
 * to accept here: matching on an unverified email would hand someone else's invitation
 * to whoever signed up with their address first. The screen points at the link instead.
 */
export const InvitationEmailUnverified: Story = {
  render: () =>
    renderWelcome({
      email: 'new.user@example.com',
      emailVerified: false,
      status: 'EMAIL_UNVERIFIED',
      isSuperAdmin: false,
      hasPendingInvitation: true,
      pendingInvitations: [],
      workspaceRequest: null,
    }),
};

/** One invitation waiting — the way out of the dead end above. */
export const InvitationWaiting: Story = {
  render: () =>
    renderWelcome({
      email: 'new.user@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: true,
      pendingInvitations: [invitation],
      workspaceRequest: null,
    }),
};

/** An accountant invited by several clients picks which one to join first. */
export const MultipleInvitations: Story = {
  render: () =>
    renderWelcome({
      email: 'accountant@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: true,
      pendingInvitations: [
        invitation,
        {
          ...invitation,
          id: 'inv-2',
          businessId: 'biz-2',
          businessName: 'Globex Inc',
          roleId: 'accountant',
        },
        {
          ...invitation,
          id: 'inv-3',
          businessId: 'biz-3',
          businessName: null,
          roleId: 'accountant',
        },
      ],
      workspaceRequest: null,
    }),
};

/** While the viewer query is in flight, nothing is asserted about the account. */
export const Loading: Story = {
  render: () => renderWelcome(null, { loading: true }),
};

/**
 * The provisioning state is unknown, so the screen says so rather than claiming
 * the user has no workspace — a network blip is not an entitlement.
 */
export const QueryFailed: Story = {
  render: () =>
    renderWelcome(null, {
      error: new CombinedError({ networkError: new Error('Failed to fetch') }),
    }),
};
