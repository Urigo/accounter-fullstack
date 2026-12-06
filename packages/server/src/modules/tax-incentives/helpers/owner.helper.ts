import type { Injector } from 'graphql-modules';
import {
  resolveReportOwner,
  type ReportOwnerAccess,
  type ReportOwnerOptions,
} from '../../auth/helpers/report-owner.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';

/**
 * The roles that may read or change a business's tax incentive regimes. The typeDefs'
 * `@requiresAnyRole` directives repeat this list as a literal (a directive argument cannot
 * reference a constant) and must be kept in sync with it.
 */
export const TAX_INCENTIVES_ROLES = ['business_owner', 'accountant'] as const;

const TAX_INCENTIVES_OPTIONS: ReportOwnerOptions = {
  allowedRoles: TAX_INCENTIVES_ROLES,
  subject: 'tax incentive regimes',
};

/** Resolves the owner a tax incentives read or write applies to, checking the caller's role. */
export function resolveTaxIncentivesOwner(
  injector: Injector,
  requestedOwnerId: string | null | undefined,
  access: ReportOwnerAccess,
): Promise<string> {
  return resolveReportOwner(injector, requestedOwnerId, access, TAX_INCENTIVES_OPTIONS);
}

/**
 * Whether the caller's membership in `ownerId` carries one of {@link TAX_INCENTIVES_ROLES}. A
 * non-throwing check for fields that hang off another type (`AdminBusiness`), where a caller
 * without the role should see an empty list instead of failing the whole parent.
 */
export async function canReadTaxIncentives(injector: Injector, ownerId: string): Promise<boolean> {
  const authContext = await injector.get(AuthContextProvider).getAuthContext();
  const normalized = ownerId.toLowerCase();
  return (authContext?.memberships ?? []).some(
    member =>
      member.businessId.toLowerCase() === normalized &&
      (TAX_INCENTIVES_ROLES as readonly string[]).includes(member.roleId),
  );
}
