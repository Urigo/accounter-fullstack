import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import type {
  IGetCurrentReadScopeQuery,
  IListAdminTenantsQuery,
  IListAdminTenantsResult,
  IRestoreReadScopeQuery,
  IWidenReadScopeToAllTenantsQuery,
} from '../types.js';

export type AdminTenantRow = IListAdminTenantsResult;

const getCurrentReadScope = sql<IGetCurrentReadScopeQuery>`
  SELECT current_setting('app.current_business_scope', true) AS scope;
`;

// Every tenant has a membership or an invitation: bootstrapNewClient creates both, and neither
// table has row-level security. Widening the read scope to them is what lets the RLS-protected
// tenant tables below answer for all tenants, without making the caller a member of any.
const widenReadScopeToAllTenants = sql<IWidenReadScopeToAllTenantsQuery>`
  SELECT set_config(
    'app.current_business_scope',
    COALESCE(array_agg(DISTINCT tenant.business_id)::text, '{}'),
    true
  ) AS scope
  FROM (
    SELECT business_id FROM accounter_schema.business_users
    UNION
    SELECT business_id FROM accounter_schema.invitations
  ) AS tenant;
`;

const restoreReadScope = sql<IRestoreReadScopeQuery>`
  SELECT set_config('app.current_business_scope', $scope!, true) AS scope;
`;

const listAdminTenants = sql<IListAdminTenantsQuery>`
  SELECT
    ba.id AS "id!",
    fe.name AS "name!",
    b.country AS "country?",
    ba.registration_date,
    fe.created_at AS "created_at!",
    (
      SELECT count(*)::int
      FROM accounter_schema.business_users bu
      JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
      WHERE bu.business_id = ba.id
        AND NOT ua.is_placeholder
    ) AS "member_count!",
    (
      SELECT count(*)::int
      FROM accounter_schema.invitations i
      WHERE i.business_id = ba.id
        AND i.accepted_at IS NULL
        AND i.expires_at > NOW()
    ) AS "pending_invitation_count!",
    EXISTS (
      SELECT 1
      FROM accounter_schema.business_users bu
      WHERE bu.business_id = ba.id
        AND bu.user_id = $viewerUserId!
    ) AS "viewer_is_member!",
    latest.id AS "invitation_id?",
    latest.email AS "invitation_email?",
    latest.role_id AS "invitation_role_id?",
    latest.created_at AS "invitation_created_at?",
    latest.expires_at AS "invitation_expires_at?",
    latest.accepted_at AS "invitation_accepted_at?"
  FROM accounter_schema.businesses_admin ba
  INNER JOIN accounter_schema.financial_entities fe ON fe.id = ba.id
  LEFT JOIN accounter_schema.businesses b ON b.id = ba.id
  LEFT JOIN LATERAL (
    SELECT i.id, i.email, i.role_id, i.created_at, i.expires_at, i.accepted_at
    FROM accounter_schema.invitations i
    WHERE i.business_id = ba.id
    ORDER BY i.created_at DESC
    LIMIT 1
  ) AS latest ON TRUE
  ORDER BY lower(fe.name), ba.id;
`;

/**
 * Cross-tenant reads for platform super-admins.
 *
 * Row-level security limits every tenant table to the request's read scope, which is the caller's
 * own memberships. Listing all tenants has to get past that on purpose. It does so by widening the
 * read scope (`app.current_business_scope`) to every tenant for the length of one transaction, and
 * only after `requireSuperAdmin()`: the caller gets no membership, writes stay pinned to their own
 * business (`app.current_business_id` is left alone), and the scope is put back before the
 * transaction hands the connection on, so nothing else in the request sees the wider scope.
 */
@Injectable({ scope: Scope.Operation })
export class AdminTenantsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private superAdminProvider: SuperAdminProvider,
  ) {}

  async listTenants(): Promise<AdminTenantRow[]> {
    const { userId } = await this.superAdminProvider.requireSuperAdmin();

    return this.db.transaction(async client => {
      const [previous] = await getCurrentReadScope.run(undefined, client);
      await widenReadScopeToAllTenants.run(undefined, client);
      const tenants = await listAdminTenants.run({ viewerUserId: userId }, client);
      // The outermost transaction() commits right after this, which drops the setting anyway.
      // Inside a caller's transaction it is a savepoint, and releasing a savepoint keeps the
      // setting, so the caller's scope is put back explicitly. On an error there is nothing to
      // put back: the rollback (to the savepoint) undoes the set_config with everything else.
      await restoreReadScope.run({ scope: previous?.scope ?? '' }, client);
      return tenants;
    });
  }
}
