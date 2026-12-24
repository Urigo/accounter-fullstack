import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { ensureUserAccount } from '../../../../__tests__/helpers/seed-helpers.js';
import type { EmailMessage } from '../../../../auth/emails.js';
import { hashSecret } from '../../../../auth/secrets.js';
import { cleanupExpiredInvitations } from '../../../../jobs/cleanup-expired-invitations.js';
import type { Environment } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import type { AuthContextProvider } from '../auth-context.provider.js';
import { AuthRateLimitsProvider } from '../auth-rate-limits.provider.js';
import type { Auth0ManagementProvider } from '../auth0-management.provider.js';
import { BusinessUsersProvider } from '../business-users.provider.js';
import type { EmailProvider } from '../email.provider.js';
import { InvitationDeliveryProvider } from '../invitation-delivery.provider.js';
import { InvitationsProvider } from '../invitations.provider.js';
import { PendingInvitationsProvider } from '../pending-invitations.provider.js';

const BUSINESS_ID = randomUUID();
const OWNER_ID = randomUUID();
const EMAIL = 'invitee@example.com';

let pool: Pool;
let db: TenantAwareDBClient;

const auth0 = {
  deleteInvitationUser: vi.fn(async (_auth0UserId: string) => undefined),
  deleteInvitationUsersByEmail: vi.fn(async (_email: string) => undefined),
  getUserProfileById: vi.fn(async (_auth0UserId: string) => null),
};
const outbox = { isConfigured: true, send: vi.fn(async (_message: EmailMessage) => undefined) };

const authContext = {
  getAuthContext: async () => ({
    authType: 'session',
    user: { userId: OWNER_ID, roleId: 'business_owner', auth0UserId: null },
    tenant: { businessId: BUSINESS_ID, roleId: 'business_owner' },
    memberships: [{ businessId: BUSINESS_ID, roleId: 'business_owner' }],
  }),
} as unknown as AuthContextProvider;

function createProviders() {
  const auth0Management = auth0 as unknown as Auth0ManagementProvider;
  const auditLogs = new AuditLogsProvider(db);
  const businessUsers = new BusinessUsersProvider(db, authContext, auth0Management, auditLogs);
  const dbProvider = new DBProvider(pool);
  return {
    businessUsers,
    invitations: new InvitationsProvider(
      db,
      {} as never,
      businessUsers,
      auditLogs,
      authContext,
      auth0Management,
    ),
    delivery: new InvitationDeliveryProvider(
      { general: { frontendUrl: 'https://app.example' } } as Environment,
      dbProvider,
      outbox as unknown as EmailProvider,
      new AuthRateLimitsProvider(dbProvider),
      new PendingInvitationsProvider(dbProvider),
      auth0Management,
    ),
  };
}

const invite = (email = EMAIL, roleId = 'employee') =>
  createProviders().invitations.insertInvitation({
    email,
    roleId,
    invitedByUserId: OWNER_ID,
    ownerId: BUSINESS_ID,
  });

async function openInvitations() {
  const { rows } = await pool.query(
    `SELECT id, user_id, role_id, email_sent_at FROM accounter_schema.invitations
     WHERE business_id = $1`,
    [BUSINESS_ID],
  );
  return rows;
}

async function memberIds(): Promise<string[]> {
  const { rows } = await pool.query<{ user_id: string }>(
    'SELECT user_id FROM accounter_schema.business_users WHERE business_id = $1',
    [BUSINESS_ID],
  );
  return rows.map(row => row.user_id);
}

const expire = (id: string) =>
  pool.query(
    `UPDATE accounter_schema.invitations SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
    [id],
  );

async function reset() {
  await pool.query('DELETE FROM accounter_schema.audit_logs WHERE business_id = $1', [BUSINESS_ID]);
  const members = await memberIds();
  await pool.query('DELETE FROM accounter_schema.business_users WHERE business_id = $1', [
    BUSINESS_ID,
  ]);
  await pool.query('DELETE FROM accounter_schema.user_accounts WHERE id = ANY($1)', [members]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type)
     VALUES ($1, 'Inviting Ltd', 'business')`,
    [BUSINESS_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
    [BUSINESS_ID],
  );
  await pool.query('INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES ($1, $1)', [
    BUSINESS_ID,
  ]);
});

beforeEach(async () => {
  vi.clearAllMocks();
  await ensureUserAccount(pool, OWNER_ID);
  await pool.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     VALUES ($1, $2, 'business_owner')`,
    [OWNER_ID, BUSINESS_ID],
  );
  db = new TenantAwareDBClient(new DBProvider(pool), authContext);
});

afterEach(async () => {
  await db.dispose();
  await reset();
});

afterAll(async () => {
  for (const table of ['businesses_admin', 'businesses', 'financial_entities']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE id = $1`, [BUSINESS_ID]);
  }
  // The pool is shared with the suites that run at the same time, and stays open.
});

describe('inviting someone', () => {
  it('stores the invitation with a member who is nobody yet, and only a hash of the token', async () => {
    const invitation = await invite();
    const [stored] = await openInvitations();
    expect(stored).toMatchObject({ id: invitation.id, role_id: 'employee', email_sent_at: null });
    expect(await memberIds()).toContain(stored.user_id);

    const { rows } = await pool.query(
      'SELECT token_hash FROM accounter_schema.invitations WHERE id = $1',
      [invitation.id],
    );
    expect(rows).toEqual([{ token_hash: hashSecret(invitation.token) }]);
  });

  it('leaves room for one open invitation per address, also when two are made at once', async () => {
    const results = await Promise.allSettled([invite(), invite()]);
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { extensions: { code: 'INVITATION_ALREADY_PENDING' } },
    });
    expect(await openInvitations()).toHaveLength(1);
    // The owner and the one placeholder: the refused one left nobody behind.
    expect(await memberIds()).toHaveLength(2);
  });

  it('replaces an invitation that expired', async () => {
    const first = await invite();
    const [{ user_id: placeholder }] = await openInvitations();
    await expire(first.id);
    const second = await invite(EMAIL, 'accountant');
    expect(await openInvitations()).toMatchObject([{ id: second.id, role_id: 'accountant' }]);
    expect(await memberIds()).not.toContain(placeholder);
  });

  it('gives whoever accepts the role the owner changed it to meanwhile', async () => {
    await invite();
    const [{ user_id: placeholder }] = await openInvitations();
    await createProviders().businessUsers.changeBusinessUserRole(placeholder, 'accountant');
    expect(await openInvitations()).toMatchObject([{ role_id: 'accountant' }]);
  });
});

describe('delivering an invitation', () => {
  it('emails the link and remembers when', async () => {
    const invitation = await invite();
    await expect(createProviders().delivery.deliver(invitation)).resolves.toBe(true);
    expect(outbox.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: EMAIL,
        subject: expect.stringContaining('Inviting Ltd'),
        text: expect.stringContaining(`https://app.example/accept-invitation/${invitation.token}`),
      }),
    );
    expect(await openInvitations()).toMatchObject([{ email_sent_at: expect.any(Date) }]);
    expect(auth0.deleteInvitationUsersByEmail).toHaveBeenCalledExactlyOnceWith(EMAIL);
  });

  it('says so when the email could not be sent, and never throws', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      outbox.send.mockRejectedValueOnce(new Error('the provider is down'));
      auth0.deleteInvitationUsersByEmail.mockRejectedValueOnce(new Error('Auth0 is down'));
      const invitation = await invite();
      await expect(createProviders().delivery.deliver(invitation)).resolves.toBe(false);
      expect(await openInvitations()).toMatchObject([{ email_sent_at: null }]);
      // The link signs someone in to the books: it stays out of the log.
      const log = stdout.mock.calls.map(([line]) => String(line)).join('');
      expect(log).toContain('invitation-email-failed');
      expect(log).not.toContain(invitation.token);
    } finally {
      stdout.mockRestore();
    }
  });
});

describe('the daily clean-up', () => {
  it('deletes expired invitations with their placeholders, and only those', async () => {
    const [expired, open] = [await invite(), await invite('other@example.com')];
    await expire(expired.id);
    await pool.query(
      `UPDATE accounter_schema.invitations SET auth0_user_id = 'auth0|invited' WHERE id = $1`,
      [expired.id],
    );
    // Other suites run on this database at the same time: look at our own business only.
    await cleanupExpiredInvitations(
      new DBProvider(pool),
      auth0 as unknown as Auth0ManagementProvider,
      { info: vi.fn(), error: vi.fn() },
    );
    expect(await openInvitations()).toMatchObject([{ id: open.id }]);
    expect(await memberIds()).toHaveLength(2);
    expect(auth0.deleteInvitationUser).toHaveBeenCalledWith('auth0|invited');
    const { rows } = await pool.query(
      `SELECT entity_id FROM accounter_schema.audit_logs
       WHERE business_id = $1 AND action = 'INVITATION_EXPIRED_CLEANUP'`,
      [BUSINESS_ID],
    );
    expect(rows).toEqual([{ entity_id: expired.id }]);
  });
});
