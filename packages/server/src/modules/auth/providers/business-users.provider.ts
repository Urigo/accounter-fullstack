import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { UUID_REGEX } from '../../../shared/constants.js';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import type { AuthContext, BusinessMembership, TenantContext } from '../../../shared/types/auth.js';
import type { NoOptionalField } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import type {
  IDeleteBusinessUserQuery,
  IGetBusinessMembersByBusinessIdsQuery,
  IGetBusinessUserIdentitiesQuery,
  IGetBusinessUsersByAuth0IdsQuery,
  IInsertBusinessUserParams,
  IInsertBusinessUserQuery,
  IListBusinessUsersQuery,
} from '../types.js';
import { AuthContextProvider } from './auth-context.provider.js';
import { Auth0ManagementProvider } from './auth0-management.provider.js';

// Validated auth context: business owner with a resolved tenant business id.
type ValidatedAuthContext = NoOptionalField<AuthContext, 'user'> & {
  tenant: NoOptionalField<TenantContext, 'businessId'>;
};

/** A user linked to a business, enriched with their Auth0 identity. */
export type BusinessUserRecord = {
  id: string;
  email: string;
  name: string | null;
  roleId: string;
  createdAt: Date;
};

// Cap on parallel Auth0 Management API lookups, to stay well within Auth0's
// rate limits even when a business has many users.
const AUTH0_LOOKUP_CONCURRENCY = 5;

/**
 * Map over `items` running at most `limit` mappers concurrently.
 * A small pool-based limiter so we don't fan out unbounded external calls
 * (and without pulling in an extra dependency).
 */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await mapper(items[current]);
    }
  });
  await Promise.all(workers);
  return results;
}

const getBusinessUsersByAuth0Ids = sql<IGetBusinessUsersByAuth0IdsQuery>`
  SELECT bu.user_id, ua.auth0_user_id, bu.business_id, bu.role_id
  FROM accounter_schema.user_accounts ua
  JOIN accounter_schema.business_users bu ON bu.user_id = ua.id
  WHERE ua.auth0_user_id IN $$auth0UserIds
  ORDER BY bu.updated_at DESC;
`;

// Memberships by user id, for resolving display names. Filtered by business as well, and the exact
// (user, business) pairs are matched in code: a user is only named within a business they belong to.
const getBusinessUserIdentities = sql<IGetBusinessUserIdentitiesQuery>`
  SELECT
    bu.user_id,
    bu.business_id,
    ua.auth0_user_id,
    (
      SELECT i.email
      FROM accounter_schema.invitations i
      WHERE i.user_id = bu.user_id
        AND i.business_id = bu.business_id
      ORDER BY i.created_at DESC
      LIMIT 1
    ) AS fallback_email
  FROM accounter_schema.business_users bu
  JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
  WHERE bu.user_id IN $$userIds
    AND bu.business_id IN $$businessIds;
`;

// Every membership of the businesses, oldest first, for listing who belongs to a business.
const getBusinessMembersByBusinessIds = sql<IGetBusinessMembersByBusinessIdsQuery>`
  SELECT user_id, business_id, role_id
  FROM accounter_schema.business_users
  WHERE business_id IN $$businessIds
  ORDER BY created_at, user_id;
`;

/** A user's membership of a business, with the role they hold in it. */
export type BusinessMemberRole = { userId: string; roleId: string };

/** A user id within the business whose records name it. */
export type BusinessUserKey = { userId: string; businessId: string };

/** A current member of a business, with their display name (null when none is known). */
export type BusinessMemberName = { name: string | null };

// A membership belongs to an account: create the account with it when the user id is new (an
// invitation's placeholder). An existing account keeps its Auth0 id.
const insertBusinessUser = sql<IInsertBusinessUserQuery>`
  WITH account AS (
    INSERT INTO accounter_schema.user_accounts (id, auth0_user_id)
      VALUES ($userId, $auth0UserId)
      ON CONFLICT (id) DO NOTHING
  )
  INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
    VALUES ($userId, $ownerId!, $roleId!)
    ON CONFLICT (user_id, business_id) DO NOTHING
    RETURNING *;
`;

// Strictly tenant-scoped: only rows for the current business are returned.
// `business_users` does not store email/name (identity lives in Auth0); the
// linked invitation email is selected as a fallback for users that have not
// yet completed Auth0 login.
const listBusinessUsers = sql<IListBusinessUsersQuery>`
  SELECT
    bu.user_id,
    ua.auth0_user_id,
    bu.role_id,
    bu.created_at,
    (
      SELECT i.email
      FROM accounter_schema.invitations i
      WHERE i.user_id = bu.user_id
        AND i.business_id = bu.business_id
      ORDER BY i.created_at DESC
      LIMIT 1
    ) AS fallback_email
  FROM accounter_schema.business_users bu
  JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
  WHERE bu.business_id = $ownerId
  ORDER BY bu.created_at DESC;
`;

// Strictly tenant-scoped: the business id guard prevents removing a membership
// that belongs to another tenant even if a valid user id is supplied.
const deleteBusinessUser = sql<IDeleteBusinessUserQuery>`
  DELETE FROM accounter_schema.business_users
  WHERE user_id = $userId
    AND business_id = $ownerId
  RETURNING user_id;
`;

function businessUserKey({ userId, businessId }: BusinessUserKey): string {
  return `${businessId}:${userId}`;
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BusinessUsersProvider {
  constructor(
    private db: TenantAwareDBClient,
    private authContextProvider: AuthContextProvider,
    private auth0ManagementProvider: Auth0ManagementProvider,
    private auditLogsProvider: AuditLogsProvider,
  ) {}

  private async batchBusinessUsersByAuth0Ids(auth0UserIds: readonly string[]) {
    const businessUsers = await getBusinessUsersByAuth0Ids.run(
      {
        auth0UserIds: auth0UserIds ? [...auth0UserIds] : [],
      },
      this.db,
    );
    return filterByKeys(auth0UserIds, businessUsers, t => t.auth0_user_id);
  }

  public getBusinessUsersByAuth0IdsLoader = new DataLoader((auth0UserIds: readonly string[]) =>
    this.batchBusinessUsersByAuth0Ids(auth0UserIds),
  );

  private async batchMemberNames(
    keys: readonly BusinessUserKey[],
  ): Promise<(BusinessMemberName | null)[]> {
    // Both columns are uuids: a malformed id cannot match, and would fail the whole query's cast.
    const valid = keys.filter(
      key => UUID_REGEX.test(key.userId) && UUID_REGEX.test(key.businessId),
    );
    if (valid.length === 0) {
      return keys.map(() => null);
    }
    const rows = await getBusinessUserIdentities.run(
      {
        userIds: [...new Set(valid.map(key => key.userId))],
        businessIds: [...new Set(valid.map(key => key.businessId))],
      },
      this.db,
    );

    // The query filters users and businesses independently, so drop the cross-matches (a requested
    // user's membership in some other requested business) before any Auth0 lookup.
    const requested = new Set(keys.map(businessUserKey));
    const matches = rows.filter(row =>
      requested.has(businessUserKey({ userId: row.user_id, businessId: row.business_id })),
    );

    const members = new Map<string, BusinessMemberName>();
    await mapWithConcurrency(matches, AUTH0_LOOKUP_CONCURRENCY, async row => {
      let profile: { email: string | null; name: string | null } | null = null;
      if (row.auth0_user_id) {
        try {
          profile = await this.auth0ManagementProvider.getUserProfileById(row.auth0_user_id);
        } catch {
          // Auth0 unavailable or unconfigured: fall back to what the database knows.
        }
      }
      members.set(businessUserKey({ userId: row.user_id, businessId: row.business_id }), {
        name: profile?.name || profile?.email || row.fallback_email || null,
      });
    });

    return keys.map(key => members.get(businessUserKey(key)) ?? null);
  }

  /**
   * Whether a user is a member of a business now, and their display name there (Auth0 name, else
   * email, else the invitation email). Resolves to null for a user who is not, or no longer, a
   * member; to `{ name: null }` for a member with no known name.
   */
  public getMemberNamesLoader = new DataLoader(
    (keys: readonly BusinessUserKey[]) => this.batchMemberNames(keys),
    { cacheKeyFn: businessUserKey },
  );

  private async batchMembersByBusinessIds(
    businessIds: readonly string[],
  ): Promise<BusinessMemberRole[][]> {
    // A malformed id cannot match, and would fail the whole query's cast.
    const valid = [...new Set(businessIds.filter(id => UUID_REGEX.test(id)))];
    if (valid.length === 0) {
      return businessIds.map(() => []);
    }
    const rows = await getBusinessMembersByBusinessIds.run({ businessIds: valid }, this.db);
    return businessIds.map(businessId =>
      rows
        .filter(row => row.business_id === businessId.toLowerCase())
        .map(row => ({ userId: row.user_id, roleId: row.role_id })),
    );
  }

  /**
   * The current members of a business, each with their role there, oldest membership first. The
   * caller decides whether the business is one the request may see.
   */
  public getMembersByBusinessIdLoader = new DataLoader((businessIds: readonly string[]) =>
    this.batchMembersByBusinessIds(businessIds),
  );

  /**
   * Display name (Auth0 name, else email, else the invitation email) of a user within a business.
   * Resolves to null for a user who is not, or no longer, a member of that business, and for a
   * member with no known name. Shares its lookups with `getMemberNamesLoader`.
   */
  public getUserDisplayNamesLoader = new DataLoader(
    async (keys: readonly BusinessUserKey[]) => {
      const members = await this.getMemberNamesLoader.loadMany(keys);
      return members.map(member => (member instanceof Error ? member : (member?.name ?? null)));
    },
    { cacheKeyFn: businessUserKey },
  );

  /**
   * Resolve every business membership for an authenticated Auth0 user.
   * Reuses the batching loader; returns an empty array when the user has no
   * memberships.
   */
  public async getMembershipsByAuth0UserId(auth0UserId: string): Promise<BusinessMembership[]> {
    const rows = await this.getBusinessUsersByAuth0IdsLoader.load(auth0UserId);
    return rows.map(row => ({
      businessId: row.business_id,
      roleId: row.role_id,
    }));
  }

  public async insertBusinessUser(params: IInsertBusinessUserParams) {
    return insertBusinessUser.run(params, this.db);
  }

  /**
   * List all users linked to the current business.
   * Restricted to business owners and strictly scoped to the caller's tenant.
   * Email/name are enriched from Auth0 (the identity system of record), with the
   * linked invitation email used as a fallback when an Auth0 lookup is unavailable.
   */
  public async listBusinessUsers(): Promise<BusinessUserRecord[]> {
    const authContext = await this.requireBusinessOwner();

    const rows = await listBusinessUsers.run({ ownerId: authContext.tenant.businessId }, this.db);

    return mapWithConcurrency(rows, AUTH0_LOOKUP_CONCURRENCY, async row => {
      let email = row.fallback_email ?? null;
      let name: string | null = null;

      if (row.auth0_user_id) {
        const profile = await this.auth0ManagementProvider.getUserProfileById(row.auth0_user_id);
        if (profile) {
          email = profile.email ?? email;
          name = profile.name ?? null;
        }
      }

      return {
        id: row.user_id,
        email: email ?? '',
        name,
        roleId: row.role_id,
        createdAt: row.created_at,
      };
    });
  }

  /**
   * Remove a user's membership from the current business.
   * Restricted to business owners and strictly scoped to the caller's tenant, so
   * a membership belonging to another business can never be removed. Deleting the
   * relation does not touch the user's global Auth0 identity.
   * Owners cannot remove themselves, which would cause an immediate self-lockout
   * (and orphan the tenant if they were the sole owner).
   * Returns false when no matching membership exists in the current business.
   */
  public async removeBusinessUser(userId: string): Promise<boolean> {
    const authContext = await this.requireBusinessOwner();

    if (userId === authContext.user.userId) {
      throw new GraphQLError('Cannot remove yourself from the business', {
        extensions: { code: 'CANNOT_REMOVE_SELF' },
      });
    }

    return this.db.transaction(async client => {
      const rows = await deleteBusinessUser.run(
        { userId, ownerId: authContext.tenant.businessId },
        client,
      );
      const removed = rows.length > 0;
      if (!removed) {
        return false;
      }

      await this.auditLogsProvider.log(
        {
          ownerId: authContext.tenant.businessId,
          userId: authContext.user.userId,
          auth0UserId: authContext.user.auth0UserId ?? undefined,
          action: 'BUSINESS_USER_REMOVED',
          entity: 'BusinessUser',
          entityId: userId,
          details: {
            removed: true,
          },
        },
        client,
      );
      return true;
    });
  }

  private async requireBusinessOwner(): Promise<ValidatedAuthContext> {
    const authContext = await this.authContextProvider.getAuthContext();

    if (!authContext) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    const { user, tenant, ...restOfAuthContext } = authContext;

    if (!tenant?.businessId) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    if (!user) {
      throw new GraphQLError('Authentication required', {
        extensions: { code: 'UNAUTHENTICATED' },
      });
    }

    if (user.roleId !== 'business_owner') {
      throw new GraphQLError('Requires role: business_owner', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    return { ...restOfAuthContext, user, tenant };
  }
}
