import { describe, expect, it, vi } from 'vitest';
import type { CallerIdentity } from '../../auth/helpers/caller-email.helper.js';
import { AcceptInvitationsProvider } from '../../auth/providers/accept-invitations.provider.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { Auth0ManagementProvider } from '../../auth/providers/auth0-management.provider.js';
import {
  PendingInvitationsProvider,
  type PendingInvitation,
} from '../../auth/providers/pending-invitations.provider.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import { UserAccountsProvider } from '../../auth/providers/user-accounts.provider.js';
import { viewerResolvers } from '../resolvers/viewer.resolver.js';

type AuthContextValue = Awaited<ReturnType<AuthContextProvider['getAuthContext']>>;

type Options = {
  superAdmin?: boolean | Error;
  pendingInvitation?: boolean | Error;
  pendingInvitations?: PendingInvitation[] | Error;
  auth0Profile?: { email: string | null; emailVerified: boolean } | null | Error;
  /** The addresses of the caller's account here. */
  addresses?: string[];
};

async function runResolver(
  authContext: AuthContextValue,
  identity: CallerIdentity | null,
  options: Options = {},
) {
  const answer = <T,>(value: T | Error) =>
    value instanceof Error ? vi.fn().mockRejectedValue(value) : vi.fn().mockResolvedValue(value);

  const authProvider = {
    getAuthContext: vi.fn().mockResolvedValue(authContext),
    getCallerIdentity: vi.fn().mockResolvedValue(identity),
  };
  const superAdminProvider = { isSuperAdmin: answer(options.superAdmin ?? false) };
  const acceptInvitationsProvider = {
    hasPendingInvitation: answer(options.pendingInvitation ?? false),
  };
  const auth0Management = { getUserEmailById: answer(options.auth0Profile ?? null) };
  const pendingInvitationsProvider = {
    getPendingInvitationsByVerifiedEmails: answer(options.pendingInvitations ?? []),
  };

  const accountsProvider = { listAddresses: answer(options.addresses ?? []) };

  const providers = new Map<unknown, unknown>([
    [AuthContextProvider, authProvider],
    [SuperAdminProvider, superAdminProvider],
    [AcceptInvitationsProvider, acceptInvitationsProvider],
    [Auth0ManagementProvider, auth0Management],
    [PendingInvitationsProvider, pendingInvitationsProvider],
    [UserAccountsProvider, accountsProvider],
  ]);
  const injector = {
    get: vi.fn((token: unknown) => {
      if (!providers.has(token)) {
        throw new Error(`Unexpected provider requested: ${String(token)}`);
      }
      return providers.get(token);
    }),
  };
  const resolver = viewerResolvers.Query!.viewer as unknown as (
    parent: unknown,
    args: unknown,
    context: { injector: { get: (token: unknown) => unknown } },
    info: unknown,
  ) => Promise<Record<string, unknown> | null>;

  return {
    result: await resolver(undefined, undefined, { injector }, undefined),
    authProvider,
    acceptInvitationsProvider,
    auth0Management,
    pendingInvitationsProvider,
  };
}

const invitation: PendingInvitation = {
  id: 'inv-1',
  businessId: 'biz-1',
  businessName: 'Acme Ltd',
  roleId: 'employee',
  expiresAt: new Date('2030-01-01T00:00:00Z'),
};

const linkedContext = {
  authType: 'jwt',
  user: { email: 'member@example.com', emailVerified: true, auth0UserId: 'auth0|member' },
} as unknown as AuthContextValue;

describe('viewer resolver', () => {
  it('reports ACTIVE when the identity resolves to an auth context', async () => {
    const { result, authProvider, acceptInvitationsProvider } = await runResolver(
      linkedContext,
      null,
    );

    expect(result).toEqual({
      email: 'member@example.com',
      emailVerified: true,
      status: 'ACTIVE',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
    });
    // The context already says who they are.
    expect(authProvider.getCallerIdentity).not.toHaveBeenCalled();
    expect(acceptInvitationsProvider.hasPendingInvitation).not.toHaveBeenCalled();
  });

  it('reports a super-admin', async () => {
    const { result } = await runResolver(linkedContext, null, { superAdmin: true });

    expect(result).toMatchObject({ status: 'ACTIVE', isSuperAdmin: true });
  });

  it('answers isSuperAdmin false instead of failing when the check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await runResolver(linkedContext, null, { superAdmin: new Error('db') });

    expect(result).toMatchObject({ status: 'ACTIVE', isSuperAdmin: false });
  });

  it('reports NO_WORKSPACE for a verified identity with no membership', async () => {
    const { result } = await runResolver(null, {
      userId: null,
      auth0UserId: 'auth0|new-user',
      email: 'new@example.com',
      emailVerified: true,
    });

    expect(result).toEqual({
      email: 'new@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
    });
  });

  it('reports EMAIL_UNVERIFIED before the email is verified', async () => {
    const { result } = await runResolver(null, {
      userId: null,
      auth0UserId: 'auth0|new-user',
      email: 'new@example.com',
      emailVerified: false,
    });

    expect(result).toEqual({
      email: 'new@example.com',
      emailVerified: false,
      status: 'EMAIL_UNVERIFIED',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      pendingInvitations: [],
    });
  });

  it('reports a pending invitation for an unlinked caller, verified or not', async () => {
    const { result, acceptInvitationsProvider } = await runResolver(
      null,
      { userId: null, auth0UserId: 'auth0|invitee', email: 'invitee@example.com', emailVerified: false },
      { pendingInvitation: true },
    );

    expect(result).toMatchObject({ status: 'EMAIL_UNVERIFIED', hasPendingInvitation: true });
    expect(acceptInvitationsProvider.hasPendingInvitation).toHaveBeenCalledWith([
      'invitee@example.com',
    ]);
  });

  it('answers hasPendingInvitation false instead of failing when the lookup fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await runResolver(
      null,
      { userId: null, auth0UserId: 'auth0|invitee', email: 'invitee@example.com', emailVerified: false },
      { pendingInvitation: new Error('db') },
    );

    expect(result).toMatchObject({ status: 'EMAIL_UNVERIFIED', hasPendingInvitation: false });
  });

  it('lists invitations waiting for a verified email', async () => {
    const { result, pendingInvitationsProvider, acceptInvitationsProvider } = await runResolver(
      null,
      { userId: null, auth0UserId: 'auth0|new-user', email: 'New@Example.com', emailVerified: true },
      { pendingInvitations: [invitation] },
    );

    expect(pendingInvitationsProvider.getPendingInvitationsByVerifiedEmails).toHaveBeenCalledWith([
      'new@example.com',
    ]);
    expect(result).toMatchObject({
      status: 'NO_WORKSPACE',
      hasPendingInvitation: true,
      pendingInvitations: [invitation],
    });
    // The list already answers whether one exists.
    expect(acceptInvitationsProvider.hasPendingInvitation).not.toHaveBeenCalled();
  });

  it('answers an empty list instead of failing when listing invitations fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await runResolver(
      null,
      { userId: null, auth0UserId: 'auth0|invitee', email: 'invitee@example.com', emailVerified: true },
      { pendingInvitations: new Error('db'), pendingInvitation: true },
    );

    // The yes/no check still answers, so the screen points at the invitation link
    // instead of saying there is nothing waiting.
    expect(result).toMatchObject({
      status: 'NO_WORKSPACE',
      hasPendingInvitation: true,
      pendingInvitations: [],
    });
  });

  it('never lists invitations for an unverified email', async () => {
    // The address is unproven, so matching on it would hand a victim's pending
    // invitation to whoever signed up with their address first. The yes/no hint
    // stays, so the screen can point at the invitation link.
    const { result, pendingInvitationsProvider } = await runResolver(
      null,
      { userId: null, auth0UserId: 'auth0|impostor', email: 'victim@example.com', emailVerified: false },
      { pendingInvitation: true, pendingInvitations: [invitation] },
    );

    expect(pendingInvitationsProvider.getPendingInvitationsByVerifiedEmails).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: 'EMAIL_UNVERIFIED',
      hasPendingInvitation: true,
      pendingInvitations: [],
    });
  });

  it('reads the Auth0 profile when the token has an email it does not mark verified', async () => {
    // The token's email_verified claim can lag behind the profile, or be absent
    // while email is present; acceptInvitation already consults the profile then.
    const { result, auth0Management } = await runResolver(
      null,
      { userId: null, auth0UserId: 'auth0|invitee', email: 'invitee@example.com', emailVerified: false },
      {
        auth0Profile: { email: 'invitee@example.com', emailVerified: true },
        pendingInvitations: [invitation],
      },
    );

    expect(auth0Management.getUserEmailById).toHaveBeenCalledWith('auth0|invitee');
    expect(result).toMatchObject({
      status: 'NO_WORKSPACE',
      emailVerified: true,
      pendingInvitations: [invitation],
    });
  });

  it('does not read the Auth0 profile when the token has a verified email', async () => {
    const { auth0Management } = await runResolver(null, {
      userId: null,
      auth0UserId: 'auth0|invitee',
      email: 'invitee@example.com',
      emailVerified: true,
    });

    expect(auth0Management.getUserEmailById).not.toHaveBeenCalled();
  });

  it('reads the email from Auth0 when the access token carries none', async () => {
    const { result, auth0Management } = await runResolver(
      null,
      { userId: null, auth0UserId: 'auth0|invitee', email: null, emailVerified: false },
      {
        auth0Profile: { email: 'invitee@example.com', emailVerified: true },
        pendingInvitations: [invitation],
      },
    );

    expect(auth0Management.getUserEmailById).toHaveBeenCalledWith('auth0|invitee');
    expect(result).toEqual({
      email: 'invitee@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      hasPendingInvitation: true,
      pendingInvitations: [invitation],
    });
  });

  it('keeps the token claims when the Auth0 lookup fails', async () => {
    const { result } = await runResolver(
      null,
      { userId: null, auth0UserId: 'auth0|invitee', email: null, emailVerified: false },
      { auth0Profile: new Error('Auth0 client not initialized') },
    );

    expect(result).toMatchObject({
      email: null,
      status: 'EMAIL_UNVERIFIED',
      hasPendingInvitation: false,
      pendingInvitations: [],
    });
  });

  it('keeps a linked member ACTIVE even when their email is unverified', async () => {
    // Membership decides: the API already serves this caller's data, so routing
    // them to /welcome would lock out a working account over a claim that is not
    // enforced anywhere else.
    const { result } = await runResolver(
      {
        authType: 'jwt',
        user: { email: 'member@example.com', emailVerified: false },
      } as unknown as AuthContextValue,
      null,
    );

    expect(result).toMatchObject({ status: 'ACTIVE', emailVerified: false });
  });

  it('trusts the addresses of an account here, and asks Auth0 nothing', async () => {
    const { result, auth0Management, pendingInvitationsProvider } = await runResolver(
      null,
      { userId: 'user-1', auth0UserId: null, email: 'former@example.com', emailVerified: true },
      {
        pendingInvitations: [invitation],
        addresses: ['former@example.com', 'second@example.com'],
      },
    );

    expect(pendingInvitationsProvider.getPendingInvitationsByVerifiedEmails).toHaveBeenCalledWith([
      'former@example.com',
      'second@example.com',
    ]);

    expect(result).toMatchObject({
      email: 'former@example.com',
      status: 'NO_WORKSPACE',
      pendingInvitations: [invitation],
    });
    expect(auth0Management.getUserEmailById).not.toHaveBeenCalled();
  });

  it('returns null when the request carries no valid credentials', async () => {
    const { result } = await runResolver(null, null);

    expect(result).toBeNull();
  });
});
