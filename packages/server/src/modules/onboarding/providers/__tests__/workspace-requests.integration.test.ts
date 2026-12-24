import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { AcceptInvitationsProvider } from '../../../auth/providers/accept-invitations.provider.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { Auth0ManagementProvider } from '../../../auth/providers/auth0-management.provider.js';
import { PendingInvitationsProvider } from '../../../auth/providers/pending-invitations.provider.js';
import { SuperAdminProvider } from '../../../auth/providers/super-admin.provider.js';
import type { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { AdminWorkspaceRequestsProvider } from '../admin-workspace-requests.provider.js';
import { WorkspaceRequestsProvider } from '../workspace-requests.provider.js';

/**
 * Workspace requests against a real database: what the statements and the table's constraints do,
 * which the mocked unit tests cannot show. The last part follows an approved request to its end:
 * the invitation `bootstrapNewClient` writes for a requester is claimed by the login that asked,
 * and no Auth0 user is unblocked or deleted on the way.
 */

// The super-admin's own tenant, and the tenant created for the approved request.
const ADMIN_TENANT = '00000000-0000-0000-0000-000000006100';
const NEW_TENANT = '00000000-0000-0000-0000-000000006101';

const SUPER_ADMIN_USER = '00000000-0000-4000-8000-000000006100';
const SUPER_ADMIN_AUTH0 = 'auth0|workspace-requests-test-super-admin';
const MEMBER_USER = '00000000-0000-4000-8000-000000006101';
const MEMBER_AUTH0 = 'auth0|workspace-requests-test-member';
const INVITED_USER = '00000000-0000-4000-8000-000000006102';

type Identity = { auth0UserId: string; email: string; emailVerified: boolean };

const person = (name: string): Identity => ({
  auth0UserId: `auth0|workspace-requests-test-${name}`,
  email: `workspace-requests-test-${name}@example.com`,
  emailVerified: true,
});
const ALICE = person('alice');
const BOB = person('bob');
const CAROL = person('carol');
const DAN = person('dan');

const DETAILS = {
  companyName: 'Workspace Requests Test Ltd.',
  companyNumber: '515555555',
  banks: 'Bank Hapoalim, Isracard',
};

let pool: Pool;
const dbClients: TenantAwareDBClient[] = [];

const auth0 = {
  getUserEmailById: vi.fn(),
  unblockUser: vi.fn(),
  deleteUser: vi.fn(),
  isUnusedInvitationUser: vi.fn(),
  createBlockedUser: vi.fn(),
};

/** The requester's side, for one signed-in person who belongs to no business. */
function requestsOf(identity: Identity | null): WorkspaceRequestsProvider {
  return new WorkspaceRequestsProvider(
    new DBProvider(pool),
    { getJwtIdentity: async () => identity } as unknown as AuthContextProvider,
    auth0 as unknown as Auth0ManagementProvider,
  );
}

/** The super-admin side, for one request by a member of the admin tenant. */
function adminRequestsOf(caller: 'super-admin' | 'member') {
  const user =
    caller === 'super-admin'
      ? { userId: SUPER_ADMIN_USER, auth0UserId: SUPER_ADMIN_AUTH0 }
      : { userId: MEMBER_USER, auth0UserId: MEMBER_AUTH0 };
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'jwt' as const,
        token: 'test-token',
        tenant: { businessId: ADMIN_TENANT },
        user: {
          ...user,
          email: '',
          roleId: 'business_owner',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  dbClients.push(db);
  // The real check, against the real `super_admins` table.
  const provider = new AdminWorkspaceRequestsProvider(
    db,
    new SuperAdminProvider(db, authContextProvider),
  );
  return { provider, db };
}

async function seedTenant(id: string, name: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)
     ON CONFLICT (id) DO NOTHING`,
    [id, name],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country)
     VALUES ($1, $1, 'ISR')
     ON CONFLICT (id) DO NOTHING`,
    [id],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses_admin (id, owner_id)
     VALUES ($1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [id],
  );
}

async function removeTenant(id: string) {
  // business_users and invitations cascade with businesses_admin.
  await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = $1', [id]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
}

async function cleanup() {
  await pool.query(
    `DELETE FROM accounter_schema.workspace_requests
     WHERE auth0_user_id LIKE 'auth0|workspace-requests-test-%'`,
  );
  await removeTenant(NEW_TENANT);
  await removeTenant(ADMIN_TENANT);
  await pool.query('DELETE FROM accounter_schema.super_admins WHERE auth0_user_id = $1', [
    SUPER_ADMIN_AUTH0,
  ]);
  // An account outlives its memberships, so a second run would find these linked already.
  await pool.query('DELETE FROM accounter_schema.user_accounts WHERE id = ANY($1)', [
    [SUPER_ADMIN_USER, MEMBER_USER, INVITED_USER],
  ]);
}

async function rowsOf(identity: Identity) {
  const { rows } = await pool.query<{
    id: string;
    status: string;
    company_name: string;
    business_id: string | null;
  }>(
    `SELECT id, status, company_name, business_id
     FROM accounter_schema.workspace_requests
     WHERE auth0_user_id = $1
     ORDER BY created_at, id`,
    [identity.auth0UserId],
  );
  return rows;
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await cleanup();

  await seedTenant(ADMIN_TENANT, 'workspace-requests-test-admin-tenant');
  await pool.query(
    `INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
     VALUES ($1, $2, $5, 'business_owner'), ($3, $4, $5, 'business_owner')`,
    [SUPER_ADMIN_USER, SUPER_ADMIN_AUTH0, MEMBER_USER, MEMBER_AUTH0, ADMIN_TENANT],
  );
  await pool.query(
    `INSERT INTO accounter_schema.super_admins (auth0_user_id, note)
     VALUES ($1, 'workspace requests integration test')
     ON CONFLICT (auth0_user_id) DO NOTHING`,
    [SUPER_ADMIN_AUTH0],
  );
});

afterAll(async () => {
  await Promise.all(dbClients.splice(0).map(client => client.dispose()));
  await cleanup();
  // Do NOT close the shared pool here — it is shared with other concurrently-running suites.
});

describe('requestWorkspace against the database', () => {
  it('keeps one open request per login: sending again replaces its details', async () => {
    const first = await requestsOf(ALICE).requestWorkspace(DETAILS);
    const second = await requestsOf(ALICE).requestWorkspace({
      ...DETAILS,
      companyName: 'Workspace Requests Test Renamed Ltd.',
      accountant: 'An accountant',
    });

    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({
      status: 'PENDING',
      email: ALICE.email,
      companyName: 'Workspace Requests Test Renamed Ltd.',
      accountant: 'An accountant',
    });
    expect(second.createdAt).toEqual(first.createdAt);
    expect(await rowsOf(ALICE)).toEqual([
      expect.objectContaining({
        id: first.id,
        status: 'PENDING',
        company_name: 'Workspace Requests Test Renamed Ltd.',
      }),
    ]);
  });

  it('ends as one row when the same login sends twice at once', async () => {
    const [one, two] = await Promise.all([
      requestsOf(CAROL).requestWorkspace(DETAILS),
      requestsOf(CAROL).requestWorkspace(DETAILS),
    ]);

    expect(one.id).toBe(two.id);
    expect(await rowsOf(CAROL)).toHaveLength(1);
  });

  it("gives a person their own request and nobody else's", async () => {
    expect(await requestsOf(BOB).getOwnLatestRequest()).toBeNull();

    const bobs = await requestsOf(BOB).requestWorkspace({ ...DETAILS, companyName: "Bob's Ltd." });

    expect(await requestsOf(BOB).getOwnLatestRequest()).toMatchObject({
      id: bobs.id,
      companyName: "Bob's Ltd.",
      email: BOB.email,
    });
    expect((await requestsOf(ALICE).getOwnLatestRequest())?.id).not.toBe(bobs.id);
    expect(await requestsOf(null).getOwnLatestRequest()).toBeNull();
  });
});

describe('the super-admin side against the database', () => {
  it('refuses a member of a business who is not a super-admin, and changes nothing', async () => {
    const { provider } = adminRequestsOf('member');
    const [alices] = await rowsOf(ALICE);

    await expect(provider.listOpenRequests()).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
    await expect(provider.declineRequest(alices!.id, 'No')).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
    expect((await rowsOf(ALICE))[0]!.status).toBe('PENDING');
  });

  it('lists the open requests, oldest first', async () => {
    const { provider } = adminRequestsOf('super-admin');

    const mine = (await provider.listOpenRequests()).filter(request =>
      request.email.startsWith('workspace-requests-test-'),
    );

    expect(mine.map(request => request.email)).toEqual([ALICE.email, CAROL.email, BOB.email]);
    expect(mine.every(request => request.status === 'PENDING')).toBe(true);
  });

  it('declines a request with a reason its requester reads, after which they can ask again', async () => {
    const { provider } = adminRequestsOf('super-admin');
    const [alices] = await rowsOf(ALICE);

    const declined = await provider.declineRequest(alices!.id, ' We only serve companies. ');

    expect(declined).toMatchObject({
      id: alices!.id,
      status: 'DECLINED',
      declineReason: 'We only serve companies.',
      businessId: null,
    });
    expect(declined.decidedAt).toBeInstanceOf(Date);
    expect(await requestsOf(ALICE).getOwnLatestRequest()).toMatchObject({
      status: 'DECLINED',
      declineReason: 'We only serve companies.',
    });
    expect((await provider.listOpenRequests()).map(request => request.id)).not.toContain(
      alices!.id,
    );

    // Decided once: a second decision finds nothing open.
    await expect(provider.declineRequest(alices!.id, null)).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
    });

    const again = await requestsOf(ALICE).requestWorkspace(DETAILS);
    expect(again.id).not.toBe(alices!.id);
    expect((await rowsOf(ALICE)).map(row => row.status)).toEqual(['DECLINED', 'PENDING']);
    expect(await requestsOf(ALICE).getOwnLatestRequest()).toMatchObject({
      id: again.id,
      status: 'PENDING',
      declineReason: null,
    });
  });

  it('leaves the request open when the tenant creation it is approved in fails', async () => {
    const { provider, db } = adminRequestsOf('super-admin');
    const [bobs] = await rowsOf(BOB);
    await seedTenant(NEW_TENANT, 'workspace-requests-test-new-tenant');

    await expect(
      db.transaction(async client => {
        await provider.lockOpenRequest(bobs!.id, client);
        await provider.markApproved(bobs!.id, NEW_TENANT, client);
        throw new Error('the tenant could not be created');
      }),
    ).rejects.toThrow('the tenant could not be created');

    expect(await rowsOf(BOB)).toEqual([
      expect.objectContaining({ status: 'PENDING', business_id: null }),
    ]);
  });
});

describe('an approved request, to the end', () => {
  it('links the request to its tenant, and the login that asked claims the invitation with no Auth0 user unblocked or deleted', async () => {
    const { provider, db } = adminRequestsOf('super-admin');
    const [bobs] = await rowsOf(BOB);
    await seedTenant(NEW_TENANT, 'workspace-requests-test-new-tenant');

    // What bootstrapNewClient does for a workspace request, inside its one transaction: lock the
    // request, invite the login that asked (not a user looked up or created by email), approve.
    const invitationId = await db.transaction(async client => {
      const requester = await provider.lockOpenRequest(bobs!.id, client);
      expect(requester).toEqual({
        id: bobs!.id,
        auth0UserId: BOB.auth0UserId,
        email: BOB.email,
      });

      await client.query(
        `INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
         VALUES ($1, NULL, $2, 'business_owner')`,
        [INVITED_USER, NEW_TENANT],
      );
      const {
        rows: [invitation],
      } = await client.query<{ id: string }>(
        `INSERT INTO accounter_schema.invitations
           (user_id, business_id, email, role_id, token_hash, auth0_user_created, auth0_user_id, expires_at)
         VALUES ($1, $2, $3, 'business_owner', 'workspace-requests-test-token', FALSE, $4, now() + interval '7 days')
         RETURNING id`,
        [INVITED_USER, NEW_TENANT, requester.email, requester.auth0UserId],
      );

      await provider.markApproved(bobs!.id, NEW_TENANT, client);
      return invitation!.id;
    });

    // The requester sees the decision...
    expect(await requestsOf(BOB).getOwnLatestRequest()).toMatchObject({
      id: bobs!.id,
      status: 'APPROVED',
      businessId: NEW_TENANT,
      declineReason: null,
    });
    // ...and it is no longer waiting for one.
    expect(
      (await adminRequestsOf('super-admin').provider.listOpenRequests()).map(request => request.id),
    ).not.toContain(bobs!.id);
    await expect(
      adminRequestsOf('super-admin').provider.declineRequest(bobs!.id, 'Too late'),
    ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });

    // The invitation is listed for the requester's verified email, as `viewer.pendingInvitations`
    // lists it on the welcome screen.
    const pending = await new PendingInvitationsProvider(
      new DBProvider(pool),
    ).getPendingInvitationsByVerifiedEmail(BOB.email);
    expect(pending).toEqual([
      expect.objectContaining({
        id: invitationId,
        businessId: NEW_TENANT,
        businessName: 'workspace-requests-test-new-tenant',
        roleId: 'business_owner',
      }),
    ]);

    // Claimed by the login that asked: a real account in use, so nothing of it is touched in Auth0.
    auth0.isUnusedInvitationUser.mockResolvedValue(false);
    const accepted = await new AcceptInvitationsProvider(
      new DBProvider(pool),
      auth0 as unknown as Auth0ManagementProvider,
      { log: vi.fn() } as unknown as AuditLogsProvider,
    ).claimInvitation(invitationId, BOB);

    expect(accepted).toEqual({ success: true, businessId: NEW_TENANT, roleId: 'business_owner' });
    const { rows: members } = await pool.query<{ user_id: string; auth0_user_id: string | null }>(
      `SELECT bu.user_id, ua.auth0_user_id
       FROM accounter_schema.business_users bu
       JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
       WHERE bu.business_id = $1`,
      [NEW_TENANT],
    );
    expect(members).toEqual([{ user_id: INVITED_USER, auth0_user_id: BOB.auth0UserId }]);
    expect(auth0.createBlockedUser).not.toHaveBeenCalled();
    expect(auth0.unblockUser).not.toHaveBeenCalled();
    expect(auth0.deleteUser).not.toHaveBeenCalled();
  });

  it('keeps the approved request when its tenant is deleted, without the link', async () => {
    await removeTenant(NEW_TENANT);

    expect(await rowsOf(BOB)).toEqual([
      expect.objectContaining({ status: 'APPROVED', business_id: null }),
    ]);
  });

  it('refuses a row the API would never write: a decision without its status', async () => {
    await expect(
      pool.query(
        `INSERT INTO accounter_schema.workspace_requests
           (auth0_user_id, email, company_name, company_number, banks, status)
         VALUES ($1, $2, 'x', '1', 'x', 'DECLINED')`,
        [DAN.auth0UserId, DAN.email],
      ),
    ).rejects.toMatchObject({ constraint: 'workspace_requests_decision_check' });
    await expect(
      pool.query(
        `INSERT INTO accounter_schema.workspace_requests
           (auth0_user_id, email, company_name, company_number, banks)
         VALUES ($1, 'Dan@Example.com', 'x', '1', 'x')`,
        [DAN.auth0UserId],
      ),
    ).rejects.toMatchObject({ constraint: 'workspace_requests_email_check' });
  });
});
