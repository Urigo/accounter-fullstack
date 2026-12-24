import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only: the transaction's client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import {
  toWorkspaceRequest,
  validateDeclineReason,
  workspaceRequestNotOpenError,
  type WorkspaceRequestRecord,
} from '../helpers/workspace-request.helper.js';
import type {
  IApproveWorkspaceRequestQuery,
  IDeclineWorkspaceRequestQuery,
  IListOpenWorkspaceRequestsQuery,
  ILockOpenWorkspaceRequestQuery,
} from '../types.js';

const listOpenWorkspaceRequests = sql<IListOpenWorkspaceRequestsQuery>`
  SELECT id, email, company_name, company_number, banks, accountant, note, status,
    decline_reason, created_at, updated_at, decided_at, business_id
  FROM accounter_schema.workspace_requests
  WHERE status = 'PENDING'
  ORDER BY created_at, id;
`;

// Only an open request is declined: the status is part of the WHERE, so a request someone else
// decided a moment ago updates nothing.
const declineWorkspaceRequest = sql<IDeclineWorkspaceRequestQuery>`
  UPDATE accounter_schema.workspace_requests
  SET status = 'DECLINED',
      decline_reason = $reason,
      decided_at = now(),
      decided_by_user_id = $decidedByUserId!
  WHERE id = $id!
    AND status = 'PENDING'
  RETURNING id, email, company_name, company_number, banks, accountant, note, status,
    decline_reason, created_at, updated_at, decided_at, business_id;
`;

// Locks the request for the transaction that creates its tenant, so a second approval or a decline
// waits, and then finds it no longer open.
const lockOpenWorkspaceRequest = sql<ILockOpenWorkspaceRequestQuery>`
  SELECT id, auth0_user_id, email
  FROM accounter_schema.workspace_requests
  WHERE id = $id!
    AND status = 'PENDING'
  FOR UPDATE;
`;

const approveWorkspaceRequest = sql<IApproveWorkspaceRequestQuery>`
  UPDATE accounter_schema.workspace_requests
  SET status = 'APPROVED',
      business_id = $businessId!,
      decided_at = now(),
      decided_by_user_id = $decidedByUserId!
  WHERE id = $id!
    AND status = 'PENDING'
  RETURNING id;
`;

/** Who asked, for the transaction that creates the tenant they asked for. */
export type OpenWorkspaceRequest = {
  id: string;
  /** The Auth0 login that sent the request, when that is how they signed in. */
  auth0UserId: string | null;
  /** That login's verified email, in lower case. */
  email: string;
};

/**
 * Workspace requests as platform super-admins handle them: the open ones, declining one, and the
 * two steps `bootstrapNewClient` takes to approve one.
 *
 * `workspace_requests` has no row-level security (a request has no tenant), so nothing in the
 * database stops a member of one business from reading everybody's requests. Every method here
 * therefore starts with `requireSuperAdmin()`, before it reads or writes anything.
 */
@Injectable({ scope: Scope.Operation })
export class AdminWorkspaceRequestsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private superAdminProvider: SuperAdminProvider,
  ) {}

  /** Every request still waiting for a decision, oldest first. */
  public async listOpenRequests(): Promise<WorkspaceRequestRecord[]> {
    await this.superAdminProvider.requireSuperAdmin();
    const rows = await listOpenWorkspaceRequests.run(undefined, this.db);
    return rows.map(toWorkspaceRequest);
  }

  /** Declines an open request. The reason, when given, is what its requester reads. */
  public async declineRequest(
    id: string,
    reason: string | null | undefined,
  ): Promise<WorkspaceRequestRecord> {
    const { userId } = await this.superAdminProvider.requireSuperAdmin();
    const [row] = await declineWorkspaceRequest.run(
      { id, reason: validateDeclineReason(reason), decidedByUserId: userId },
      this.db,
    );
    if (!row) {
      throw workspaceRequestNotOpenError();
    }
    return toWorkspaceRequest(row);
  }

  /**
   * Finds the open request a tenant is about to be created for, and locks it until the caller's
   * transaction ends. Throws when it is not open (decided already, or not a request).
   */
  public async lockOpenRequest(id: string, client: PoolClient): Promise<OpenWorkspaceRequest> {
    await this.superAdminProvider.requireSuperAdmin();
    const [row] = await lockOpenWorkspaceRequest.run({ id }, client);
    if (!row) {
      throw workspaceRequestNotOpenError();
    }
    return { id: row.id, auth0UserId: row.auth0_user_id, email: row.email };
  }

  /**
   * Marks a request approved and links it to the tenant created for it, inside the transaction
   * that created the tenant: both are saved or neither is.
   */
  public async markApproved(id: string, businessId: string, client: PoolClient): Promise<void> {
    const { userId } = await this.superAdminProvider.requireSuperAdmin();
    const [row] = await approveWorkspaceRequest.run(
      { id, businessId, decidedByUserId: userId },
      client,
    );
    if (!row) {
      throw workspaceRequestNotOpenError();
    }
  }
}
