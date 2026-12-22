import { useContext } from 'react';
import { getMembershipRole } from '../../../../helpers/memberships.js';
import { UserContext, type UserInfo } from '../../../../providers/index.js';

const EDITOR_ROLES = new Set(['business_owner', 'accountant']);

/**
 * Whether the user can save this business's 6111 settings. The server only writes to the request's
 * write target, and only a single-business scope pins that target to the viewed business; in a
 * wider scope the server prefers the user's primary business, which need not be this one.
 */
export function canEditShaam6111Settings(
  context: Pick<UserInfo['context'], 'memberships' | 'activeReadScope'> | null | undefined,
  businessId: string,
): boolean {
  const scope = context?.activeReadScope ?? [];
  const role = getMembershipRole(context, businessId);
  return scope.length === 1 && scope[0] === businessId && !!role && EDITOR_ROLES.has(role);
}

export function useCanEditShaam6111Settings(businessId: string): boolean {
  const { userContext } = useContext(UserContext);
  return canEditShaam6111Settings(userContext?.context, businessId);
}
