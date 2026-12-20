import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import {
  narrowReadScope,
  readScopeFromMemberships,
  resolveWriteTargetBusinessId,
} from '../../../shared/helpers/auth-scope.js';
import type { AuthContext } from '../../../shared/types/auth.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { AuthContextProvider } from './auth-context.provider.js';

/**
 * Single, reusable entry point for request-level business scope decisions.
 *
 * Resolvers and providers should use this rather than re-implementing scope
 * narrowing or reaching into the admin context per module:
 * - reads default to all accessible businesses, narrowed by request args;
 * - writes require an explicit, membership-validated single target;
 * - per-business preferences are resolved within the authorized read scope.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ScopeProvider {
  constructor(
    private authContextProvider: AuthContextProvider,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private requireAuthContext(): Promise<AuthContext> {
    return this.authContextProvider.requireAuthContext();
  }

  /**
   * The request's active business: the one row-level security binds every write to. Derived
   * with the same `resolveWriteTargetBusinessId` helper as `TenantAwareDBClient`, so the two
   * cannot drift. Throws `FORBIDDEN` when there is no active business.
   */
  public async getActiveBusinessId(): Promise<string> {
    const authContext = await this.requireAuthContext();
    const writeTarget = resolveWriteTargetBusinessId(
      authContext.tenant.businessId,
      authContext.activeReadScope,
    );
    if (!writeTarget) {
      throw new GraphQLError('No active business for the authenticated user', {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return writeTarget.toLowerCase();
  }

  /** Whether `businessId` is the request's active business (case-insensitive). */
  public async isActiveBusiness(businessId: string): Promise<boolean> {
    return (await this.getActiveBusinessId()) === businessId.toLowerCase();
  }

  /**
   * Throws `FORBIDDEN` unless the caller's membership in `businessId` carries one of
   * `allowedRoles` (case-insensitive business ids). The `@requiresAnyRole` directive only checks
   * the caller's primary membership; this checks a specific business the caller may be acting on.
   */
  public async assertRoleInBusiness(
    businessId: string,
    allowedRoles: readonly string[],
    subject?: string,
  ): Promise<void> {
    const authContext = await this.requireAuthContext();
    const normalizedBusinessId = businessId.toLowerCase();
    const hasRole = (authContext.memberships ?? []).some(
      membership =>
        membership.businessId.toLowerCase() === normalizedBusinessId &&
        allowedRoles.includes(membership.roleId),
    );
    if (!hasRole) {
      throw new GraphQLError(
        subject
          ? `Your role in business ${normalizedBusinessId} does not allow access to its ${subject}`
          : `Your role in business ${normalizedBusinessId} does not allow this action`,
        { extensions: { code: 'FORBIDDEN' } },
      );
    }
  }

  /**
   * The effective read scope: the request's authorized scope
   * (header ∩ memberships, resolved by the auth context) narrowed by the
   * optionally-provided args business ids. Defaults to all accessible
   * businesses. Throws when args request a business outside the authorized
   * scope (callers must reject, never broaden).
   */
  public async getReadScope(argsBusinessIds?: string[]): Promise<string[]> {
    const authContext = await this.requireAuthContext();
    const baseScope =
      authContext.activeReadScope ?? readScopeFromMemberships(authContext.memberships ?? []);

    if (!argsBusinessIds || argsBusinessIds.length === 0) {
      return baseScope.businessIds;
    }

    const allowed = baseScope.businessIds.map(businessId => ({ businessId, roleId: '' }));
    const narrowed = narrowReadScope(allowed, argsBusinessIds);
    if (!narrowed) {
      throw new GraphQLError('Requested business scope is outside the authorized read scope', {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return narrowed.businessIds;
  }

  /**
   * Validate and return the single write-target business. Writes always take an
   * explicit business id (never inferred from the read scope); the target must
   * be one of the user's memberships.
   */
  public async resolveWriteTarget(requestedBusinessId: string | null | undefined): Promise<string> {
    const authContext = await this.requireAuthContext();

    if (!requestedBusinessId) {
      throw new GraphQLError('An explicit target businessId is required for writes', {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }

    const normalizedRequestedId = requestedBusinessId.toLowerCase();
    const isMember = (authContext.memberships ?? []).some(
      membership => membership.businessId.toLowerCase() === normalizedRequestedId,
    );
    if (!isMember) {
      throw new GraphQLError('Not authorized to write to the requested business', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    return normalizedRequestedId;
  }

  /**
   * Resolve a single business preference (e.g. `defaultLocalCurrency`) for a
   * specific business within the authorized read scope. Replaces per-field
   * reads of the request's single admin context, so multi-business reads can
   * resolve preferences from each row's owning business.
   */
  public async getBusinessPreference<K extends keyof AdminContext>(
    businessId: string,
    key: K,
  ): Promise<AdminContext[K] | null> {
    const scope = await this.getReadScope();
    const scopedBusinessId = scope.find(id => id.toLowerCase() === businessId.toLowerCase());
    if (!scopedBusinessId) {
      throw new GraphQLError('Business is outside the authorized read scope', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    const adminContext =
      await this.adminContextProvider.adminContextByOwnerIdLoader.load(scopedBusinessId);
    return adminContext ? adminContext[key] : null;
  }
}
