import type { Injector } from 'graphql-modules';
import {
  resolveReportOwner,
  type ReportOwnerAccess,
  type ReportOwnerOptions,
} from '../../auth/helpers/report-owner.helper.js';

/**
 * The roles that may read or change a business's form 1344. The typeDefs' `@requiresAnyRole`
 * directives repeat this list as a literal (a directive argument cannot reference a constant) and
 * must be kept in sync with it.
 */
export const REPORT_1344_ROLES = ['business_owner', 'accountant'] as const;

const REPORT_1344_OPTIONS: ReportOwnerOptions = {
  allowedRoles: REPORT_1344_ROLES,
  subject: '1344 data',
};

/**
 * Resolves the owner (company) a form 1344 read or write applies to, checking the caller's role
 * against {@link REPORT_1344_ROLES}. A write requires the owner to be the active business, so that
 * row-level security and the check agree. See `resolveReportOwner` for the rules.
 */
export function resolveReport1344Owner(
  injector: Injector,
  requestedOwnerId: string | null | undefined,
  access: ReportOwnerAccess,
): Promise<string> {
  return resolveReportOwner(injector, requestedOwnerId, access, REPORT_1344_OPTIONS);
}
