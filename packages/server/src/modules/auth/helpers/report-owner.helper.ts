import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { resolveWriteTargetBusinessId } from '../../../shared/helpers/auth-scope.js';
import { roleForReading } from '../../../shared/helpers/read-only-role.js';
import type { AuthContext } from '../../../shared/types/auth.js';
import { AuthContextProvider } from '../providers/auth-context.provider.js';
import { ScopeProvider } from '../providers/scope.provider.js';

/**
 * Owner (business) resolution and role checks shared by the annual reports (form 1214, form 901א,
 * the annual revenue report). Report-agnostic: each report passes the roles it allows and a short
 * description of its data for error messages.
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

async function requireAuthContext(injector: Injector): Promise<AuthContext> {
  const authContext = await injector.get(AuthContextProvider).getAuthContext();
  if (!authContext) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  return authContext;
}

/**
 * The request's active business: the one row-level security binds every write to. Derived exactly
 * as `TenantAwareDBClient` derives `app.current_business_id`, so the two cannot drift.
 */
async function getActiveWriteTarget(injector: Injector): Promise<string> {
  const authContext = await requireAuthContext(injector);
  const writeTarget = resolveWriteTargetBusinessId(
    authContext.tenant.businessId,
    authContext.activeReadScope,
  );
  if (!writeTarget) {
    throw new GraphQLError('No active business for the authenticated user', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
  return writeTarget;
}

/**
 * Whether `ownerId` is the request's active business (the session's write target). A read that
 * depends on session-wide settings is only consistent for that owner. The annual tax computation
 * is not such a read: it takes the owner it is for (`loadAnnualTaxData`).
 */
export async function isActiveReportOwner(injector: Injector, ownerId: string): Promise<boolean> {
  return (await getActiveWriteTarget(injector)).toLowerCase() === ownerId.toLowerCase();
}

/**
 * Whether the caller's membership in `ownerId` carries one of `options.allowedRoles`. The
 * non-throwing form of {@link assertReportOwnerRole}, for fields that return an empty value to a
 * caller without the role instead of failing. `ownerId` is compared case-insensitively. Still
 * throws `UNAUTHENTICATED` when there is no auth context, rather than returning `false`.
 *
 * For a `read`, a read-only member counts as the role it reads as (`roleForReading`). For a
 * `write`, which is what a caller that does not say gets, the membership's own role is compared,
 * so a read-only member never passes.
 */
export async function hasReportOwnerRole(
  injector: Injector,
  ownerId: string,
  options: Pick<ReportOwnerOptions, 'allowedRoles'>,
  access: ReportOwnerAccess = 'write',
): Promise<boolean> {
  const authContext = await requireAuthContext(injector);
  const normalizedOwnerId = ownerId.toLowerCase();
  return (authContext.memberships ?? []).some(
    member =>
      member.businessId.toLowerCase() === normalizedOwnerId &&
      options.allowedRoles.includes(
        access === 'read' ? roleForReading(member.roleId) : member.roleId,
      ),
  );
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
  access: ReportOwnerAccess = 'write',
): Promise<void> {
  if (!(await hasReportOwnerRole(injector, ownerId, options, access))) {
    throw new GraphQLError(
      `Your role in business ${ownerId.toLowerCase()} does not allow access to its ${options.subject}`,
      {
        extensions: { code: 'FORBIDDEN' },
      },
    );
  }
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
  const ownerId = requestedOwnerId?.toLowerCase();
  if (!ownerId) {
    const activeOwnerId = (await getActiveWriteTarget(injector)).toLowerCase();
    await assertReportOwnerRole(injector, activeOwnerId, options, access);
    return activeOwnerId;
  }

  const scopeProvider = injector.get(ScopeProvider);
  if (access === 'read') {
    await scopeProvider.getReadScope([ownerId]);
    await assertReportOwnerRole(injector, ownerId, options, access);
    return ownerId;
  }

  await scopeProvider.resolveWriteTarget(ownerId);
  await assertReportOwnerRole(injector, ownerId, options, access);
  const activeOwnerId = (await getActiveWriteTarget(injector)).toLowerCase();
  if (activeOwnerId !== ownerId) {
    throw new GraphQLError(
      `Switch the active business to ${ownerId} to edit its ${options.subject} (the active business is ${activeOwnerId})`,
      { extensions: { code: 'FORBIDDEN' } },
    );
  }
  return ownerId;
}
