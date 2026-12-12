import { GraphQLError } from 'graphql';
import { createInvitationForCurrentBusiness } from '../helpers/create-invitation.helper.js';
import { invalidTokenError } from '../helpers/invitations.helper.js';
import { AcceptInvitationsProvider } from '../providers/accept-invitations.provider.js';
import { AuthContextProvider } from '../providers/auth-context.provider.js';
import { InvitationsProvider } from '../providers/invitations.provider.js';
import type { AuthModule } from '../types.js';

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
          originalError: error instanceof Error ? error : undefined,
          extensions: { code: 'INVITATION_LIST_FAILED' },
        });
      }
    },
  },
  Mutation: {
    createInvitation: (_, { email, roleId }, { injector }) =>
      createInvitationForCurrentBusiness(injector, email, roleId),
    acceptInvitation: async (_, { token }, { injector }) => {
      const authContextProvider = injector.get(AuthContextProvider);
      const authContext = await authContextProvider.getAuthContext();
      const jwtIdentity = authContext ? null : await authContextProvider.getJwtIdentity();

      const identity = authContext?.user ?? jwtIdentity;
      const auth0UserId = identity?.auth0UserId ?? null;
      // Pass the email only when the token marks it verified. Otherwise the provider
      // resolves the verified email from the Auth0 profile instead.
      const authenticatedUserEmail = (identity?.emailVerified && identity.email) || null;

      // Only a signed-in end user can accept an invitation, for themselves. API keys and the
      // gateway control-plane identity carry no Auth0 subject, and are rejected explicitly too.
      if (
        !auth0UserId ||
        authContext?.authType === 'apiKey' ||
        authContext?.authType === 'gatewayControlPlane'
      ) {
        throw new GraphQLError('Authentication required', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }

      const normalizedToken = token.trim();
      if (!normalizedToken) {
        throw invalidTokenError();
      }

      try {
        return await injector
          .get(AcceptInvitationsProvider)
          .acceptInvitation(normalizedToken, auth0UserId, authenticatedUserEmail);
      } catch (error) {
        if (error instanceof GraphQLError) {
          throw error;
        }

        throw new GraphQLError('Failed to accept invitation', {
          extensions: { code: 'INVITATION_ACCEPT_FAILED' },
        });
      }
    },
    claimInvitation: async (_, { invitationId }, { injector }) => {
      const authContextProvider = injector.get(AuthContextProvider);

      // Read the identity straight from the verified token rather than from an
      // auth context: the callers this exists for have no membership, so they
      // have no auth context at all. A caller who already has one still works —
      // their token carries the same claims.
      const identity = await authContextProvider.getJwtIdentity();

      if (!identity) {
        throw new GraphQLError('Authentication required', {
          extensions: { code: 'UNAUTHENTICATED' },
        });
      }

      try {
        return await injector
          .get(AcceptInvitationsProvider)
          .claimInvitation(invitationId, identity);
      } catch (error) {
        if (error instanceof GraphQLError) {
          throw error;
        }

        throw new GraphQLError('Failed to accept invitation', {
          extensions: { code: 'INVITATION_ACCEPT_FAILED' },
        });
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
          originalError: error instanceof Error ? error : undefined,
          extensions: { code: 'INVITATION_REVOCATION_FAILED' },
        });
      }
    },
  },
};
