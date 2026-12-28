import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  alreadyAcceptedError,
  emailMismatchError,
  emailNotVerifiedError,
  expiredTokenError,
} from '../helpers/invitations.helper.js';
import { AcceptInvitationsProvider } from '../providers/accept-invitations.provider.js';
import { AuthContextProvider } from '../providers/auth-context.provider.js';
import { invitationsResolvers } from '../resolvers/invitations.resolver.js';

const CALLER = {
  userId: null,
  auth0UserId: 'auth0|caller',
  email: 'invitee@example.com',
  emailVerified: true,
};
const ACCEPTED = { success: true, businessId: 'business-1', roleId: 'employee' };

const authContext = { getCallerIdentity: vi.fn() };
const invitations = { acceptInvitation: vi.fn(), claimInvitation: vi.fn() };

type Mutation = (
  source: unknown,
  args: { token: string } | { invitationId: string },
  context: { injector: { get(token: unknown): unknown } },
  info: GraphQLResolveInfo,
) => Promise<unknown>;

const context = {
  injector: {
    get(token: unknown) {
      if (token === AuthContextProvider) return authContext;
      if (token === AcceptInvitationsProvider) return invitations;
      throw new Error(`Unexpected token: ${String(token)}`);
    },
  },
};
const { acceptInvitation, claimInvitation } = invitationsResolvers.Mutation as unknown as Record<
  'acceptInvitation' | 'claimInvitation',
  Mutation
>;
const accept = (token: string) =>
  acceptInvitation({}, { token }, context, {} as GraphQLResolveInfo);
const claim = (invitationId: string) =>
  claimInvitation({}, { invitationId }, context, {} as GraphQLResolveInfo);

beforeEach(() => {
  vi.resetAllMocks();
  authContext.getCallerIdentity.mockResolvedValue(CALLER);
  invitations.acceptInvitation.mockResolvedValue(ACCEPTED);
  invitations.claimInvitation.mockResolvedValue(ACCEPTED);
});

describe('acceptInvitation and claimInvitation', () => {
  it('act for whoever is signed in, member of a business or not', async () => {
    await expect(accept('  token-1  ')).resolves.toEqual(ACCEPTED);
    expect(invitations.acceptInvitation).toHaveBeenCalledWith('token-1', CALLER);
    await expect(claim('invitation-1')).resolves.toEqual(ACCEPTED);
    expect(invitations.claimInvitation).toHaveBeenCalledWith('invitation-1', CALLER);
  });

  it('refuse everyone else before looking up the invitation, so no address is revealed', async () => {
    authContext.getCallerIdentity.mockResolvedValue(null);
    for (const attempt of [accept('token-1'), claim('invitation-1')]) {
      await expect(attempt).rejects.toMatchObject({
        message: 'Authentication required',
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }
    expect(invitations.acceptInvitation).not.toHaveBeenCalled();
    expect(invitations.claimInvitation).not.toHaveBeenCalled();
  });

  it('refuse an empty token', async () => {
    await expect(accept('   ')).rejects.toMatchObject({ extensions: { code: 'TOKEN_INVALID' } });
    expect(invitations.acceptInvitation).not.toHaveBeenCalled();
  });

  it.each([
    [
      'INVITATION_EMAIL_MISMATCH',
      emailMismatchError('invitee@example.com', 'alias@example.com'),
      /sent to invitee@example\.com, but you are signed in as alias@example\.com/,
    ],
    ['TOKEN_EXPIRED', expiredTokenError(), /expired/],
    ['TOKEN_ALREADY_USED', alreadyAcceptedError(), /already been used/],
    ['EMAIL_NOT_VERIFIED', emailNotVerifiedError('alias@example.com'), /not verified/],
  ])('pass %s on with a message that says what to do', async (code, error, message) => {
    invitations.acceptInvitation.mockRejectedValue(error);
    await expect(accept('token-1')).rejects.toMatchObject({
      message: expect.stringMatching(message),
      extensions: { code },
    });
  });

  it('keep the details of an unexpected failure to the log', async () => {
    invitations.acceptInvitation.mockRejectedValue(new Error('column "x" does not exist'));
    const error = await accept('token-1').catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(GraphQLError);
    expect(error).toMatchObject({
      message: 'Failed to accept invitation',
      extensions: { code: 'INVITATION_ACCEPT_FAILED' },
    });
  });
});
