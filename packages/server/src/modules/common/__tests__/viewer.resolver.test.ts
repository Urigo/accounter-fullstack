import { describe, expect, it, vi } from 'vitest';
import type { CallerIdentity } from '../../auth/helpers/caller-email.helper.js';
import { AcceptInvitationsProvider } from '../../auth/providers/accept-invitations.provider.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  PendingInvitationsProvider,
  type PendingInvitation,
} from '../../auth/providers/pending-invitations.provider.js';
import { SecondStepProvider } from '../../auth/providers/second-step.provider.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import { UserAccountsProvider } from '../../auth/providers/user-accounts.provider.js';
import { viewerResolvers } from '../resolvers/viewer.resolver.js';

type AuthContextValue = Awaited<ReturnType<AuthContextProvider['getAuthContext']>>;

type Options = {
  superAdmin?: boolean | Error;
  pendingInvitation?: boolean | Error;
  pendingInvitations?: PendingInvitation[] | Error;
  /** The addresses of the caller's account: by default the one it is known by. */
  addresses?: string[];
  secondStepDue?: Date | null | Error;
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
  const pendingInvitationsProvider = {
    getPendingInvitationsByVerifiedEmails: answer(options.pendingInvitations ?? []),
  };

  const accountsProvider = {
    listAddresses: answer(options.addresses ?? (identity?.email ? [identity.email] : [])),
  };

  const secondStepProvider = { getDueDate: answer(options.secondStepDue ?? null) };

  const providers = new Map<unknown, unknown>([
    [AuthContextProvider, authProvider],
    [SuperAdminProvider, superAdminProvider],
    [AcceptInvitationsProvider, acceptInvitationsProvider],
    [PendingInvitationsProvider, pendingInvitationsProvider],
    [UserAccountsProvider, accountsProvider],
    [SecondStepProvider, secondStepProvider],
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
    pendingInvitationsProvider,
    secondStepProvider,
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
  authType: 'session',
  user: { userId: 'member-1', email: 'member@example.com', emailVerified: true },
} as unknown as AuthContextValue;

const newcomer: CallerIdentity = { userId: 'user-1', email: 'new@example.com' };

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
      secondStepDue: null,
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

  it('says when a second step is due, in a workspace or not', async () => {
    const secondStepDue = new Date('2030-01-31T00:00:00Z');
    const member = await runResolver(linkedContext, null, { secondStepDue });
    expect(member.result).toMatchObject({ status: 'ACTIVE', secondStepDue });
    expect(member.secondStepProvider.getDueDate).toHaveBeenCalledWith('member-1');

    const other = await runResolver(null, newcomer, { secondStepDue });
    expect(other.result).toMatchObject({ status: 'NO_WORKSPACE', secondStepDue });
    expect(other.secondStepProvider.getDueDate).toHaveBeenCalledWith('user-1');
  });

  it('leaves the reminder out instead of failing when the check fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await runResolver(linkedContext, null, { secondStepDue: new Error('db') });

    expect(result).toMatchObject({ status: 'ACTIVE', secondStepDue: null });
  });

  it('reports NO_WORKSPACE for someone with no membership', async () => {
    const { result } = await runResolver(null, newcomer);

    expect(result).toEqual({
      email: 'new@example.com',
      emailVerified: true,
      status: 'NO_WORKSPACE',
      isSuperAdmin: false,
      secondStepDue: null,
      hasPendingInvitation: false,
      pendingInvitations: [],
    });
  });

  it('lists the invitations for any address of the account', async () => {
    const { result, pendingInvitationsProvider, acceptInvitationsProvider } = await runResolver(
      null,
      newcomer,
      { pendingInvitations: [invitation], addresses: ['new@example.com', 'second@example.com'] },
    );

    expect(pendingInvitationsProvider.getPendingInvitationsByVerifiedEmails).toHaveBeenCalledWith([
      'new@example.com',
      'second@example.com',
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
    const { result } = await runResolver(null, newcomer, {
      pendingInvitations: new Error('db'),
      pendingInvitation: true,
    });

    // The yes/no check still answers, so the screen points at the invitation link
    // instead of saying there is nothing waiting.
    expect(result).toMatchObject({
      status: 'NO_WORKSPACE',
      hasPendingInvitation: true,
      pendingInvitations: [],
    });
  });

  it('answers hasPendingInvitation false instead of failing when that check fails too', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await runResolver(null, newcomer, { pendingInvitation: new Error('db') });

    expect(result).toMatchObject({ status: 'NO_WORKSPACE', hasPendingInvitation: false });
  });

  it('looks for no invitation when the account has no address', async () => {
    const { result, pendingInvitationsProvider, acceptInvitationsProvider } = await runResolver(
      null,
      { ...newcomer, email: null },
      { pendingInvitation: true, pendingInvitations: [invitation] },
    );

    expect(result).toEqual({
      email: null,
      emailVerified: false,
      status: 'EMAIL_UNVERIFIED',
      isSuperAdmin: false,
      secondStepDue: null,
      hasPendingInvitation: false,
      pendingInvitations: [],
    });
    expect(pendingInvitationsProvider.getPendingInvitationsByVerifiedEmails).not.toHaveBeenCalled();
    expect(acceptInvitationsProvider.hasPendingInvitation).not.toHaveBeenCalled();
  });

  it('keeps a member ACTIVE whose account has no address', async () => {
    // Membership decides: the API already serves this caller's data, so routing
    // them to /welcome would lock out a working account.
    const { result } = await runResolver(
      {
        authType: 'session',
        user: { email: '', emailVerified: false },
      } as unknown as AuthContextValue,
      null,
    );

    expect(result).toMatchObject({ status: 'ACTIVE', email: null, emailVerified: false });
  });

  it('returns null when the request carries no valid credentials', async () => {
    const { result } = await runResolver(null, null);

    expect(result).toBeNull();
  });
});
