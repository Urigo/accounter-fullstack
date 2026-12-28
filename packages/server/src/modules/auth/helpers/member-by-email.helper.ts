import type { Injector } from 'graphql-modules';
import { Auth0ManagementProvider } from '../providers/auth0-management.provider.js';
import { BusinessUsersProvider } from '../providers/business-users.provider.js';

/**
 * The user id of a member of `businessId` who signs in with `email`, or null. Only addresses their
 * owner has verified count, so typing someone's address does not claim them. Auth0 is asked about
 * the members whose address is not known here yet.
 */
export async function findMemberUserIdByEmail(
  injector: Injector,
  businessId: string,
  email: string,
): Promise<string | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const businessUsers = injector.get(BusinessUsersProvider);
  const memberId = await businessUsers.getMemberIdByEmail(businessId, normalizedEmail);
  if (memberId) {
    return memberId;
  }
  const auth0UserIds = await injector
    .get(Auth0ManagementProvider)
    .getVerifiedUserIdsByEmail(normalizedEmail);
  for (const auth0UserId of auth0UserIds) {
    const rows = await businessUsers.getBusinessUsersByAuth0IdsLoader.load(auth0UserId);
    const membership = rows.find(row => row.business_id === businessId);
    if (membership?.user_id) {
      return membership.user_id;
    }
  }
  return null;
}
