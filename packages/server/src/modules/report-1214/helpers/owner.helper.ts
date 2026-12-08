import type { Injector } from 'graphql-modules';
import {
  isActiveReportOwner,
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
 * Whether `ownerId` is the request's active business (the session's write target). Reads that
 * depend on session-wide settings (e.g. the tax computation, which reads the session's admin
 * context) are only consistent for that owner.
 */
export function isActiveReport1214Owner(injector: Injector, ownerId: string): Promise<boolean> {
  return isActiveReportOwner(injector, ownerId);
}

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
