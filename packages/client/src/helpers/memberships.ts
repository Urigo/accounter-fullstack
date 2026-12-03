import type { UserInfo } from '../providers/index.js';

/**
 * The user's role in a business, or undefined when the user is not a member of it (or there is no
 * user context, or no business).
 *
 * Only the lookup: which roles may do what, and in which business, stays with each caller.
 */
export function getMembershipRole(
  context: Pick<UserInfo['context'], 'memberships'> | null | undefined,
  businessId: string | null | undefined,
): string | undefined {
  if (!context || !businessId) {
    return undefined;
  }
  return context.memberships.find(membership => membership.businessId === businessId)?.role;
}
