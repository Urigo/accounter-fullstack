import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import type { CallerIdentity } from '../helpers/caller-email.helper.js';
import { createInvitationForCurrentBusiness } from '../helpers/create-invitation.helper.js';
import { invalidTokenError } from '../helpers/invitations.helper.js';
import { AcceptInvitationsProvider } from '../providers/accept-invitations.provider.js';
import { AuthContextProvider } from '../providers/auth-context.provider.js';
import { InvitationsProvider } from '../providers/invitations.provider.js';
import type { AuthModule } from '../types.js';

const { log } = getLogger(import.meta.url);

/**
 * Whoever is signed in: the person an invitation is accepted for. Not an auth context, which people
 * with no business yet, whom this exists for, do not have.
 */
async function requireCaller(injector: Injector): Promise<CallerIdentity> {
  const caller = await injector.get(AuthContextProvider).getCallerIdentity();
  if (!caller) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  return caller;
}

function toAcceptError(error: unknown): GraphQLError {
  if (error instanceof GraphQLError) {
    return error;
  }
  log('error', 'invitation-accept-failed', { error: serializeError(error) });
  return new GraphQLError('Failed to accept invitation', {
    extensions: { code: 'INVITATION_ACCEPT_FAILED' },
  });
}

export const invitationsResolvers: AuthModule.Resolvers = {
  Query: {
    listInvitations: async (_, __, { injector }) => {
      try {
        return await injector.get(InvitationsProvider).listInvitations();
      } catch (error) {
        if (error instanceof GraphQLError) {
          throw error;
        }

        throw new GraphQLError('Failed to list invitations', {
          cause: error,
          extensions: { code: 'INVITATION_LIST_FAILED' },
        });
      }
    },
  },
  Mutation: {
    createInvitation: (_, { email, roleId, inviteRemovedMember }, { injector }) =>
      createInvitationForCurrentBusiness(injector, email, roleId, inviteRemovedMember),
    acceptInvitation: async (_, { token }, { injector }) => {
      // Asked before the invitation is looked up, so that an anonymous caller learns nothing of it.
      const caller = await requireCaller(injector);
      const normalizedToken = token.trim();
      if (!normalizedToken) {
        throw invalidTokenError();
      }
      try {
        return await injector
          .get(AcceptInvitationsProvider)
          .acceptInvitation(normalizedToken, caller);
      } catch (error) {
        throw toAcceptError(error);
      }
    },
    claimInvitation: async (_, { invitationId }, { injector }) => {
      const caller = await requireCaller(injector);
      try {
        return await injector.get(AcceptInvitationsProvider).claimInvitation(invitationId, caller);
      } catch (error) {
        throw toAcceptError(error);
      }
    },
    revokeInvitation: async (_, { id }, { injector }) => {
      try {
        return await injector.get(InvitationsProvider).revokeInvitation(id);
      } catch (error) {
        if (error instanceof GraphQLError) {
          throw error;
        }

        throw new GraphQLError('Failed to revoke invitation', {
          cause: error,
          extensions: { code: 'INVITATION_REVOCATION_FAILED' },
        });
      }
    },
  },
};
