import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { DBProvider } from '../../app-providers/db.provider.js';
import { normalizeEmail, resolveCallerEmail } from '../../auth/helpers/caller-email.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { Auth0ManagementProvider } from '../../auth/providers/auth0-management.provider.js';
import {
  toWorkspaceRequest,
  validateWorkspaceRequestInput,
  workspaceRequestEmailNotVerifiedError,
  workspaceRequestUnauthenticatedError,
  type WorkspaceRequestDetailsInput,
  type WorkspaceRequestRecord,
} from '../helpers/workspace-request.helper.js';
import type {
  IGetLatestWorkspaceRequestOfUserQuery,
  IUpsertOpenWorkspaceRequestQuery,
} from '../types.js';

// One statement: a login has at most one open request (the partial unique index
// workspace_requests_one_open_per_user), and sending again replaces its details. Nothing is read
// first and acted on later, so two submits at once end as one row.
const upsertOpenWorkspaceRequest = sql<IUpsertOpenWorkspaceRequestQuery>`
  INSERT INTO accounter_schema.workspace_requests
    (auth0_user_id, email, company_name, company_number, banks, accountant, note)
  VALUES
    ($auth0UserId!, $email!, $companyName!, $companyNumber!, $banks!, $accountant, $note)
  ON CONFLICT (auth0_user_id) WHERE status = 'PENDING'
  DO UPDATE SET
    email = EXCLUDED.email,
    company_name = EXCLUDED.company_name,
    company_number = EXCLUDED.company_number,
    banks = EXCLUDED.banks,
    accountant = EXCLUDED.accountant,
    note = EXCLUDED.note
  RETURNING id, email, company_name, company_number, banks, accountant, note, status,
    decline_reason, created_at, updated_at, decided_at, business_id;
`;

const getLatestWorkspaceRequestOfUser = sql<IGetLatestWorkspaceRequestOfUserQuery>`
  SELECT id, email, company_name, company_number, banks, accountant, note, status,
    decline_reason, created_at, updated_at, decided_at, business_id
  FROM accounter_schema.workspace_requests
  WHERE auth0_user_id = $auth0UserId!
  ORDER BY created_at DESC, id DESC
  LIMIT 1;
`;

/**
 * A person's own workspace requests: sending one, and reading the latest.
 *
 * Deliberately uses the raw pool rather than `TenantAwareDBClient`: the callers this exists for
 * belong to no business, so the tenant-scoped client would throw UNAUTHENTICATED. `workspace_requests`
 * has no row-level security either, so the only thing keeping one person's request from another is
 * the filter on the login. That login is therefore never an argument: both methods take it from
 * the request's verified token, and a caller can reach no row but their own through this class.
 * The super-admin side is `AdminWorkspaceRequestsProvider`.
 */
@Injectable({ scope: Scope.Operation })
export class WorkspaceRequestsProvider {
  constructor(
    private dbProvider: DBProvider,
    private authContextProvider: AuthContextProvider,
    private auth0ManagementProvider: Auth0ManagementProvider,
  ) {}

  /**
   * Stores the caller's request for a workspace. A caller with an open request replaces its
   * details; one whose last request was approved or declined opens a new one.
   *
   * The requester is the verified token's subject and that login's verified email, read the way
   * `viewer` and `claimInvitation` read them, so the request, the invitation an approval creates
   * and the claim of that invitation all agree on the address.
   */
  public async requestWorkspace(
    input: WorkspaceRequestDetailsInput,
  ): Promise<WorkspaceRequestRecord> {
    const identity = await this.authContextProvider.getJwtIdentity();
    if (!identity?.auth0UserId) {
      throw workspaceRequestUnauthenticatedError();
    }

    const { email, emailVerified } = await resolveCallerEmail(
      this.auth0ManagementProvider,
      identity,
    );
    const verifiedEmail = emailVerified ? normalizeEmail(email) : null;
    if (!verifiedEmail) {
      throw workspaceRequestEmailNotVerifiedError();
    }

    const details = validateWorkspaceRequestInput(input);

    const [row] = await upsertOpenWorkspaceRequest.run(
      { auth0UserId: identity.auth0UserId, email: verifiedEmail, ...details },
      this.dbProvider.pool,
    );
    if (!row) {
      throw new Error('The workspace request was not stored');
    }
    return toWorkspaceRequest(row);
  }

  /**
   * The caller's latest request, whatever its status; null for a caller who never sent one, and
   * for one with no sign-in of their own (an API key, no credentials).
   */
  public async getOwnLatestRequest(): Promise<WorkspaceRequestRecord | null> {
    const identity = await this.authContextProvider.getJwtIdentity();
    if (!identity?.auth0UserId) {
      return null;
    }
    const [row] = await getLatestWorkspaceRequestOfUser.run(
      { auth0UserId: identity.auth0UserId },
      this.dbProvider.pool,
    );
    return row ? toWorkspaceRequest(row) : null;
  }
}
