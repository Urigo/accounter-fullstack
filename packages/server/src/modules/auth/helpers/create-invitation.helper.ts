import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AuthContextProvider } from '../providers/auth-context.provider.js';
import { BusinessUsersProvider } from '../providers/business-users.provider.js';
import { InvitationDeliveryProvider } from '../providers/invitation-delivery.provider.js';
import { InvitationsProvider } from '../providers/invitations.provider.js';
import {
  ALLOWED_ROLES,
  alreadyMemberError,
  invitationPendingError,
  removedMemberError,
} from './invitations.helper.js';

/**
 * Invite `email` to the caller's business with `roleId`: the createInvitation mutation, also used
 * by payroll's inviteEmployee. Only a business owner may invite. Returns the stored invitation
 * with its one-time token, and whether it was emailed.
 *
 * An address that somebody who was removed still signs in with is refused, unless the owner said
 * that it is still theirs (`inviteRemovedMember`).
 */
export async function createInvitationForCurrentBusiness(
  injector: Injector,
  email: string,
  roleId: string,
  inviteRemovedMember?: boolean | null,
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
  const invitations = injector.get(InvitationsProvider);

  const existingInvitation = await invitations.getInvitationByEmailLoader.load(normalizedEmail);
  if (existingInvitation.length > 0) {
    throw invitationPendingError();
  }
  const businessUsers = injector.get(BusinessUsersProvider);
  if (await businessUsers.getMemberIdByEmail(businessId, normalizedEmail)) {
    throw alreadyMemberError();
  }
  if (!inviteRemovedMember && (await businessUsers.isRemovedMember(businessId, normalizedEmail))) {
    throw removedMemberError(normalizedEmail);
  }

  const invitation = await invitations.insertInvitation({
    email: normalizedEmail,
    roleId,
    invitedByUserId: authContext.user.userId,
    ownerId: businessId,
  });
  const emailSent = await injector.get(InvitationDeliveryProvider).deliver(invitation);
  return { ...invitation, emailSent };
}
