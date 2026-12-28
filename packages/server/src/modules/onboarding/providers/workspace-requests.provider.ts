import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { DBProvider } from '../../app-providers/db.provider.js';
import { normalizeEmail, resolveCallerEmail } from '../../auth/helpers/caller-email.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { Auth0ManagementProvider } from '../../auth/providers/auth0-management.provider.js';
import { UserAccountsProvider } from '../../auth/providers/user-accounts.provider.js';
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

// One statement: a person has at most one open request (the partial unique index
// workspace_requests_one_open_per_account), and sending again replaces its details. Nothing is read
// first and acted on later, so two submits at once end as one row.
const upsertOpenWorkspaceRequest = sql<IUpsertOpenWorkspaceRequestQuery>`
  INSERT INTO accounter_schema.workspace_requests
    (user_id, email, company_name, company_number, banks, accountant, note)
  VALUES
    ($userId!, $email!, $companyName!, $companyNumber!, $banks!, $accountant, $note)
  ON CONFLICT (user_id) WHERE status = 'PENDING'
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
  WHERE user_id = $userId!
  ORDER BY created_at DESC, id DESC
  LIMIT 1;
`;

/**
 * A person's own workspace requests: sending one, and reading the latest.
 *
 * Deliberately uses the raw pool rather than `TenantAwareDBClient`: the callers this exists for
 * belong to no business, so the tenant-scoped client would throw UNAUTHENTICATED. `workspace_requests`
 * has no row-level security either, so the only thing keeping one person's request from another is
 * the filter on the account. That account is therefore never an argument: both methods take it from
 * who is signed in, and a caller can reach no row but their own through this class.
 * The super-admin side is `AdminWorkspaceRequestsProvider`.
 */
@Injectable({ scope: Scope.Operation })
export class WorkspaceRequestsProvider {
  constructor(
    private dbProvider: DBProvider,
    private authContextProvider: AuthContextProvider,
    private auth0ManagementProvider: Auth0ManagementProvider,
    private accounts: UserAccountsProvider,
  ) {}

  /**
   * Stores the caller's request for a workspace. A caller with an open request replaces its
   * details; one whose last request was approved or declined opens a new one.
   *
   * The requester is the person who is signed in and their verified email, read the way `viewer`
   * and `claimInvitation` read it, so the request, the invitation an approval creates and the
   * claim of that invitation all agree on the address.
   */
  public async requestWorkspace(
    input: WorkspaceRequestDetailsInput,
  ): Promise<WorkspaceRequestRecord> {
    const caller = await this.authContextProvider.getCallerIdentity();
    if (!caller) {
      throw workspaceRequestUnauthenticatedError();
    }

    const { email, emailVerified } = await resolveCallerEmail(this.auth0ManagementProvider, caller);
    const verifiedEmail = emailVerified ? normalizeEmail(email) : null;
    if (!verifiedEmail) {
      throw workspaceRequestEmailNotVerifiedError();
    }

    const details = validateWorkspaceRequestInput(input);
    const userId = await this.accounts.openForCaller(caller, verifiedEmail);

    const [row] = await upsertOpenWorkspaceRequest.run(
      { userId, email: verifiedEmail, ...details },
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
    const caller = await this.authContextProvider.getCallerIdentity();
    if (!caller?.userId) {
      return null;
    }
    const [row] = await getLatestWorkspaceRequestOfUser.run(
      { userId: caller.userId },
      this.dbProvider.pool,
    );
    return row ? toWorkspaceRequest(row) : null;
  }
}
