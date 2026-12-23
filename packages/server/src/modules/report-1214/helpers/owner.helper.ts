import type { Injector } from 'graphql-modules';
import {
  resolveReportOwner,
  type ReportOwnerAccess,
  type ReportOwnerOptions,
} from '../../auth/helpers/report-owner.helper.js';

/**
 * The roles that may read or change a business's form 1214 data. The typeDefs' `@requiresAnyRole`
 * directives repeat this list as a literal (a directive argument cannot reference a constant) and
 * must be kept in sync with it.
 */
export const REPORT_1214_ROLES = ['business_owner', 'accountant'] as const;

const REPORT_1214_OPTIONS: ReportOwnerOptions = {
  allowedRoles: REPORT_1214_ROLES,
  subject: '1214 data',
};

/**
 * Resolves the owner (company) a form 1214 read or write applies to, checking the caller's role
 * against {@link REPORT_1214_ROLES}. See `resolveReportOwner` for the rules.
 */
export function resolveReport1214Owner(
  injector: Injector,
  requestedOwnerId: string | null | undefined,
  access: ReportOwnerAccess,
): Promise<string> {
  return resolveReportOwner(injector, requestedOwnerId, access, REPORT_1214_OPTIONS);
}
