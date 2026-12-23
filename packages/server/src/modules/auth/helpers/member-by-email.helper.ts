import type { Injector } from 'graphql-modules';
import { Auth0ManagementProvider } from '../providers/auth0-management.provider.js';
import { BusinessUsersProvider } from '../providers/business-users.provider.js';

/**
 * The local user id of a member of `businessId` who signs in with `email`, or null. Only logins
 * whose email Auth0 reports as verified count, so typing someone's address does not claim them.
 */
export async function findMemberUserIdByEmail(
  injector: Injector,
  businessId: string,
  email: string,
): Promise<string | null> {
  const auth0UserIds = await injector
    .get(Auth0ManagementProvider)
    .getVerifiedUserIdsByEmail(email.trim().toLowerCase());
  const businessUsers = injector.get(BusinessUsersProvider);
  for (const auth0UserId of auth0UserIds) {
    const rows = await businessUsers.getBusinessUsersByAuth0IdsLoader.load(auth0UserId);
    const membership = rows.find(row => row.business_id === businessId);
    if (membership?.user_id) {
      return membership.user_id;
    }
  }
  return null;
}
