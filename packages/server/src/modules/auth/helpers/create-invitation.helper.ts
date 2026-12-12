import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AuthContextProvider } from '../providers/auth-context.provider.js';
import { Auth0ManagementProvider } from '../providers/auth0-management.provider.js';
import { InvitationsProvider } from '../providers/invitations.provider.js';
import { ALLOWED_ROLES, mapAuth0Error } from './invitations.helper.js';

/**
 * Invite `email` to the caller's business with `roleId`: the createInvitation mutation, also used
 * by payroll's inviteEmployee. Only a business owner may invite. Returns the stored invitation
 * with its one-time token.
 */
export async function createInvitationForCurrentBusiness(
  injector: Injector,
  email: string,
  roleId: string,
) {
  const authContext = await injector.get(AuthContextProvider).getAuthContext();

  if (!authContext?.user || !authContext.tenant?.businessId) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }

  if (authContext.user.roleId !== 'business_owner') {
    throw new GraphQLError('Requires role: business_owner', {
      extensions: { code: 'FORBIDDEN' },
    });
  }

  if (!ALLOWED_ROLES.has(roleId)) {
    throw new GraphQLError(`Invalid roleId: ${roleId}`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const businessId = authContext.tenant.businessId;
  const invitedByUserId = authContext.user.userId;

  const existingInvitation = await injector
    .get(InvitationsProvider)
    .getInvitationByEmailLoader.load(normalizedEmail);

  if ((existingInvitation?.length ?? 0) > 0) {
    throw new GraphQLError('An active invitation already exists for this user', {
      extensions: { code: 'INVITATION_ALREADY_PENDING' },
    });
  }

  let auth0User: { userId: string; created: boolean };
  try {
    auth0User = await injector.get(Auth0ManagementProvider).createBlockedUser(normalizedEmail);
  } catch (error) {
    throw mapAuth0Error(error);
  }
  const auth0UserId = auth0User.userId;

  try {
    return await injector.get(InvitationsProvider).insertInvitation({
      email: normalizedEmail,
      roleId,
      auth0UserId,
      auth0UserCreated: auth0User.created,
      invitedByUserId,
      ownerId: businessId,
    });
  } catch (error) {
    // An Auth0 user that existed before this invitation is not ours to clean up.
    if (!auth0User.created) {
      throw error;
    }
    // If DB operations fail, attempt to clean up the created Auth0 user to prevent dangling
    // resources, unless a concurrent invitation has meanwhile reused it.
    const auth0Management = injector.get(Auth0ManagementProvider);
    try {
      const stillNeeded =
        (await injector.get(InvitationsProvider).isAuth0UserReferenced(auth0UserId)) ||
        !(await auth0Management.isUnusedInvitationUser(auth0UserId));
      if (!stillNeeded) {
        await auth0Management.deleteUser(auth0UserId);
      }
    } catch (cleanupError) {
      console.error(`Failed to cleanup Auth0 user ${auth0UserId} after DB error:`, cleanupError);
    }
    // Re-throw the original error to ensure the GraphQL operation fails correctly.
    throw error;
  }
}
