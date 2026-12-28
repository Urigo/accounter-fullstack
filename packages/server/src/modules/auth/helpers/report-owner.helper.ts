import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { ScopeProvider } from '../providers/scope.provider.js';

/**
 * Owner (business) resolution and role checks shared by the annual reports (form 1214, form 901א,
 * the annual revenue report). Report-agnostic: each report passes the roles it allows and a short
 * description of its data for error messages.
 *
 * The auth primitives live on `AuthContextProvider` / `ScopeProvider`; this module only applies the
 * report policy (which roles are allowed, and that writes target the request's active business).
 */

export type ReportOwnerAccess = 'read' | 'write';

export interface ReportOwnerOptions {
  /**
   * The roles that may read or change the report's data. A `@requiresAnyRole` directive on the
   * typeDefs repeats this list as a literal (a directive argument cannot reference a constant) and
   * must be kept in sync with it.
   */
  allowedRoles: readonly string[];
  /** What the report's data is called in error messages, e.g. `1214 data`. */
  subject: string;
}

/**
 * Whether `ownerId` is the request's active business (the session's write target). A read that
 * depends on session-wide settings is only consistent for that owner. The annual tax computation
 * is not such a read: it takes the owner it is for (`loadAnnualTaxData`).
 */
export async function isActiveReportOwner(injector: Injector, ownerId: string): Promise<boolean> {
  return injector.get(ScopeProvider).isActiveBusiness(ownerId);
}

/**
 * Whether the caller's membership in `ownerId` carries one of `options.allowedRoles`. The
 * non-throwing form of {@link assertReportOwnerRole}, for fields that return an empty value to a
 * caller without the role instead of failing. `ownerId` is compared case-insensitively. Still
 * throws `UNAUTHENTICATED` when there is no auth context, rather than returning `false`.
 */
export async function hasReportOwnerRole(
  injector: Injector,
  ownerId: string,
  options: Pick<ReportOwnerOptions, 'allowedRoles'>,
): Promise<boolean> {
  try {
    await injector
      .get(ScopeProvider)
      .assertRoleInBusiness(ownerId, options.allowedRoles, options.subject);
    return true;
  } catch (error) {
    if (error instanceof GraphQLError && error.extensions?.code === 'FORBIDDEN') {
      return false;
    }
    throw error;
  }
}

/**
 * Throws `FORBIDDEN` unless the caller's membership in `ownerId` carries one of
 * `options.allowedRoles` (see {@link hasReportOwnerRole} for the non-throwing form). The
 * `@requiresAnyRole` directive only checks the role of the caller's primary membership, while the
 * business acted on may be another one: an explicit `ownerId`, or the active business an
 * `x-business-scope` header switched to. `ownerId` is compared case-insensitively.
 */
export async function assertReportOwnerRole(
  injector: Injector,
  ownerId: string,
  options: ReportOwnerOptions,
): Promise<void> {
  await injector
    .get(ScopeProvider)
    .assertRoleInBusiness(ownerId, options.allowedRoles, options.subject);
}

/**
 * Resolves the owner (company) an annual report read or write applies to. The result is
 * lowercased: the UUID scalar keeps the caller's case, while Postgres returns UUIDs in lowercase.
 *
 * - An explicit `ownerId` is checked against the caller's access, as other per-business modules
 *   do: reads must be within the read scope (`ScopeProvider.getReadScope`), writes must target a
 *   business the caller is a member of (`ScopeProvider.resolveWriteTarget`). Both throw `FORBIDDEN`
 *   otherwise.
 * - For an explicit `ownerId`, reads and writes alike, the caller's membership in that business
 *   must also carry one of `options.allowedRoles`: the `@requiresAnyRole` directive only checks the
 *   role of the caller's primary membership. Otherwise `FORBIDDEN`.
 * - A write must also target the request's active business. Row-level security binds every write
 *   to it (`app.current_business_id`), so a write to another business the caller belongs to would
 *   otherwise delete nothing and still look like it succeeded.
 * - Without an `ownerId`, the request's active business is used, and the caller's role is checked
 *   there too: the directive reads the primary membership's role, which an `x-business-scope`
 *   switch to another business does not update.
 * - A `read` does not imply that the owner is the request's active business. A computation bound
 *   to the session (one that reads `getVerifiedAdminContext` or another active-business default)
 *   is only consistent for the active business, so pass it the owner, or gate it with
 *   {@link isActiveReportOwner}.
 */
export async function resolveReportOwner(
  injector: Injector,
  requestedOwnerId: string | null | undefined,
  access: ReportOwnerAccess,
  options: ReportOwnerOptions,
): Promise<string> {
  const scopeProvider = injector.get(ScopeProvider);
  const ownerId = requestedOwnerId?.toLowerCase();
  if (!ownerId) {
    const activeOwnerId = (await scopeProvider.getActiveBusinessId()).toLowerCase();
    await scopeProvider.assertRoleInBusiness(activeOwnerId, options.allowedRoles, options.subject);
    return activeOwnerId;
  }

  if (access === 'read') {
    await scopeProvider.getReadScope([ownerId]);
    await scopeProvider.assertRoleInBusiness(ownerId, options.allowedRoles, options.subject);
    return ownerId;
  }

  await scopeProvider.resolveWriteTarget(ownerId);
  await scopeProvider.assertRoleInBusiness(ownerId, options.allowedRoles, options.subject);
  const activeOwnerId = (await scopeProvider.getActiveBusinessId()).toLowerCase();
  if (activeOwnerId !== ownerId) {
    throw new GraphQLError(
      `Switch the active business to ${ownerId} to edit its ${options.subject} (the active business is ${activeOwnerId})`,
      { extensions: { code: 'FORBIDDEN' } },
    );
  }
  return ownerId;
}
