import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only: the transaction's client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { UUID_REGEX } from '../../../shared/constants.js';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import type { AuthContext, TenantContext } from '../../../shared/types/auth.js';
import type { NoOptionalField } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import type {
  IDeleteBusinessUserQuery,
  IGetBusinessMembersByBusinessIdsQuery,
  IGetBusinessUserIdentitiesQuery,
  IGetBusinessUsersByAuth0IdsQuery,
  IGetMemberByEmailQuery,
  IInsertBusinessUserParams,
  IInsertBusinessUserQuery,
  IIsRemovedMemberQuery,
  IListBusinessUsersQuery,
  ILockBusinessMembersQuery,
  IUpdateBusinessUserRoleQuery,
  IUpdatePendingInvitationRoleQuery,
} from '../types.js';
import { AuthContextProvider } from './auth-context.provider.js';
import { Auth0ManagementProvider } from './auth0-management.provider.js';

// Validated auth context: business owner with a resolved tenant business id.
type ValidatedAuthContext = NoOptionalField<AuthContext, 'user'> & {
  tenant: NoOptionalField<TenantContext, 'businessId'>;
};

/** The roles a person can hold in a business. API keys have roles of their own. */
export const MEMBER_ROLES = ['business_owner', 'accountant', 'employee'] as const;

/** A user linked to a business, with who they are. */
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
    ua.email,
    ua.display_name,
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
// invitation's placeholder).
const insertBusinessUser = sql<IInsertBusinessUserQuery>`
  WITH account AS (
    INSERT INTO accounter_schema.user_accounts (id)
      VALUES ($userId!)
      ON CONFLICT (id) DO NOTHING
  )
  INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
    VALUES ($userId!, $ownerId!, $roleId!)
    ON CONFLICT (user_id, business_id) DO NOTHING
    RETURNING *;
`;

const getMemberByEmail = sql<IGetMemberByEmailQuery>`
  SELECT bu.user_id
  FROM accounter_schema.business_users bu
  JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
  WHERE bu.business_id = $businessId!
    AND (
      ua.email = $email!
      OR EXISTS (
        SELECT 1 FROM accounter_schema.user_identities ui
        WHERE ui.user_id = ua.id AND ui.email = $email! AND ui.removed_at IS NULL
      )
    )
  LIMIT 1;
`;

// Whoever was removed keeps their account, and can accept what is sent to an address that counts as
// theirs. For an account with no address of its own that is what Auth0 says, so the address of any
// login, or the one in the audit log when nobody signed in to it since logins are kept here.
const isRemovedMember = sql<IIsRemovedMemberQuery>`
  SELECT EXISTS (
    SELECT 1
    FROM accounter_schema.audit_logs removal
    JOIN accounter_schema.user_accounts ua ON ua.id::TEXT = removal.entity_id
    WHERE removal.business_id = $businessId!
      AND removal.action = 'BUSINESS_USER_REMOVED'
      AND NOT ua.is_placeholder
      AND NOT EXISTS (
        SELECT 1 FROM accounter_schema.business_users bu
        WHERE bu.user_id = ua.id AND bu.business_id = removal.business_id
      )
      AND (
        ua.email = $email!
        OR (ua.opened_at IS NULL AND removal.details ->> 'email' = $email!)
        OR EXISTS (
          SELECT 1 FROM accounter_schema.user_identities ui
          WHERE ui.user_id = ua.id
            AND ui.email = $email!
            AND ui.removed_at IS NULL
            AND (ui.email_confirmed OR ua.email IS NULL)
        )
      )
  ) AS "removed!";
`;

// All of them, so that two owners who change each other at once take turns.
const lockBusinessMembers = sql<ILockBusinessMembersQuery>`
  SELECT user_id, role_id
  FROM accounter_schema.business_users
  WHERE business_id = $ownerId!
  ORDER BY user_id
  FOR UPDATE;
`;

const updateBusinessUserRole = sql<IUpdateBusinessUserRoleQuery>`
  UPDATE accounter_schema.business_users
  SET role_id = $roleId!
  WHERE user_id = $userId!
    AND business_id = $ownerId!;
`;

// Someone who did not accept yet gets the role of the invitation when they do.
const updatePendingInvitationRole = sql<IUpdatePendingInvitationRoleQuery>`
  UPDATE accounter_schema.invitations
  SET role_id = $roleId!
  WHERE user_id = $userId!
    AND business_id = $ownerId!
    AND accepted_at IS NULL;
`;

// Strictly tenant-scoped: only rows for the current business are returned.
// The invitation's email is a fallback for users whose own is not known here yet.
const listBusinessUsers = sql<IListBusinessUsersQuery>`
  SELECT
    bu.user_id,
    ua.auth0_user_id,
    ua.email,
    ua.display_name,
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
// Their invitation goes with the membership, so this is the last chance to read its address.
const deleteBusinessUser = sql<IDeleteBusinessUserQuery>`
  DELETE FROM accounter_schema.business_users bu
  USING accounter_schema.user_accounts ua
  WHERE ua.id = bu.user_id
    AND bu.user_id = $userId
    AND bu.business_id = $ownerId
  RETURNING COALESCE(
    ua.email,
    (
      SELECT LOWER(i.email)
      FROM accounter_schema.invitations i
      WHERE i.user_id = bu.user_id
        AND i.business_id = bu.business_id
      ORDER BY i.created_at DESC
      LIMIT 1
    )
  ) AS email;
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
      const { name, email } = await this.identify(row);
      members.set(businessUserKey({ userId: row.user_id, businessId: row.business_id }), {
        name: name || email,
      });
    });

    return keys.map(key => members.get(businessUserKey(key)) ?? null);
  }

  /**
   * Whether a user is a member of a business now, and their display name there (else their email,
   * else the invitation's). Resolves to null for a user who is not, or no longer, a member; to
   * `{ name: null }` for a member with no known name.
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
   * Display name (else email, else the invitation's email) of a user within a business.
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

  public async insertBusinessUser(params: IInsertBusinessUserParams, client?: PoolClient) {
    return insertBusinessUser.run(params, client ?? this.db);
  }

  /** The member of the business who signs in with this address, as far as is known here. */
  public async getMemberIdByEmail(businessId: string, email: string): Promise<string | null> {
    const [member] = await getMemberByEmail.run({ businessId, email }, this.db);
    return member?.user_id ?? null;
  }

  /** Whether somebody who was removed from the business could accept an invitation to the address. */
  public async isRemovedMember(businessId: string, email: string): Promise<boolean> {
    const [{ removed }] = await isRemovedMember.run({ businessId, email }, this.db);
    return removed;
  }

  /**
   * List all users linked to the current business.
   * Restricted to business owners and strictly scoped to the caller's tenant.
   */
  public async listBusinessUsers(): Promise<BusinessUserRecord[]> {
    const authContext = await this.requireBusinessOwner();

    const rows = await listBusinessUsers.run({ ownerId: authContext.tenant.businessId }, this.db);

    return mapWithConcurrency(rows, AUTH0_LOOKUP_CONCURRENCY, async row => {
      const { name, email } = await this.identify(row);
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
   * Who a member is, as their account knows it. Auth0 fills in for someone who still signs in only
   * with it, and the invitation for someone who never signed in.
   */
  private async identify(row: {
    auth0_user_id: string | null;
    email: string | null;
    display_name: string | null;
    fallback_email: string | null;
  }): Promise<{ name: string | null; email: string | null }> {
    const profile =
      row.auth0_user_id && !(row.email && row.display_name)
        ? await this.auth0ManagementProvider
            .getUserProfileById(row.auth0_user_id)
            // Auth0 is unavailable: make do with what is known here.
            .catch(() => null)
        : null;
    return {
      name: row.display_name || profile?.name || null,
      email: row.email || profile?.email || row.fallback_email || null,
    };
  }

  /**
   * Gives a member of the current business another role. Only an owner can, and not to themself, so
   * a business always keeps an owner. Null for a user who is not a member.
   */
  public async changeBusinessUserRole(
    userId: string,
    roleId: string,
  ): Promise<BusinessUserRecord | null> {
    const { user, tenant } = await this.requireBusinessOwner();
    const ownerId = tenant.businessId;
    if (!(MEMBER_ROLES as readonly string[]).includes(roleId)) {
      throw new GraphQLError(`Invalid roleId: ${roleId}`, {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
    if (userId === user.userId) {
      throw new GraphQLError('You cannot change your own role. Another owner has to do it.', {
        extensions: { code: 'CANNOT_CHANGE_OWN_ROLE' },
      });
    }

    const changed = await this.db.transaction(async client => {
      const member = await this.lockMember(client, { userId, ownerId, actingUserId: user.userId });
      if (!member || member.role_id === roleId) {
        return !!member;
      }
      await updateBusinessUserRole.run({ userId, ownerId, roleId }, client);
      await updatePendingInvitationRole.run({ userId, ownerId, roleId }, client);
      await this.auditLogsProvider.log(
        {
          ownerId,
          userId: user.userId,
          auth0UserId: user.auth0UserId ?? undefined,
          action: 'USER_ROLE_CHANGED',
          entity: 'BusinessUser',
          entityId: userId,
          details: { from: member.role_id, to: roleId },
        },
        client,
      );
      return true;
    });
    if (!changed) {
      return null;
    }
    const members = await this.listBusinessUsers();
    return members.find(member => member.id === userId) ?? null;
  }

  /**
   * Locks the members of the business and returns one of them. Refuses an acting owner who stopped
   * being one while waiting: two owners could otherwise remove each other at the same time.
   */
  private async lockMember(
    client: PoolClient,
    { userId, ownerId, actingUserId }: { userId: string; ownerId: string; actingUserId: string },
  ) {
    const members = await lockBusinessMembers.run({ ownerId }, client);
    const roleOf = (id: string) => members.find(member => member.user_id === id);
    if (roleOf(actingUserId)?.role_id !== 'business_owner') {
      throw new GraphQLError('Requires role: business_owner', {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return roleOf(userId);
  }

  /**
   * Remove a user's membership from the current business.
   * Restricted to business owners and strictly scoped to the caller's tenant, so
   * a membership belonging to another business can never be removed. The person keeps
   * their account and their other businesses.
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

    const ownerId = authContext.tenant.businessId;
    return this.db.transaction(async client => {
      await this.lockMember(client, { userId, ownerId, actingUserId: authContext.user.userId });
      const [removed] = await deleteBusinessUser.run({ userId, ownerId }, client);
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
          details: { removed: true, email: removed.email },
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
