import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import type { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { ensureUserAccount } from '../../../../__tests__/helpers/seed-helpers.js';
import { AcceptInvitationsProvider } from '../accept-invitations.provider.js';
import type { Auth0ManagementProvider } from '../auth0-management.provider.js';

let pool: Pool;

// The existing member belongs to FIRST_BUSINESS and is invited to SECOND_BUSINESS.
const FIRST_BUSINESS_ID = '00000000-0000-0000-0000-0000000009a0';
const SECOND_BUSINESS_ID = '00000000-0000-0000-0000-0000000009af';
const THIRD_BUSINESS_ID = '00000000-0000-0000-0000-0000000009ae';
const EXISTING_USER_ID = '00000000-0000-4000-8000-0000000009b1';
const PLACEHOLDER_USER_ID = '00000000-0000-4000-8000-0000000009b2';
// A second invitation's placeholder, in the third business.
const OTHER_PLACEHOLDER_USER_ID = '00000000-0000-4000-8000-0000000009b3';
// An account whose memberships were all removed.
const FORMER_MEMBER_USER_ID = '00000000-0000-4000-8000-0000000009b4';
const FORMER_MEMBER_AUTH0_USER_ID = 'auth0|accept-invitations-integration-former-member';
const NEW_AUTH0_USER_ID = 'auth0|accept-invitations-integration-new-user';
const EXISTING_AUTH0_USER_ID = 'auth0|accept-invitations-integration-existing';
const PLACEHOLDER_AUTH0_USER_ID = 'auth0|accept-invitations-integration-placeholder';
const INVITEE_EMAIL = 'accept-invitations-integration@example.com';
const TOKEN = 'accept-invitations-integration-token';
const OTHER_TOKEN = 'accept-invitations-integration-other-token';

const auth0 = {
  unblockUser: vi.fn(),
  deleteUser: vi.fn(),
  isUnusedInvitationUser: vi.fn(),
  getUserEmailById: vi.fn(),
};

function createProvider() {
  return new AcceptInvitationsProvider(
    new DBProvider(pool),
    auth0 as unknown as Auth0ManagementProvider,
    { log: vi.fn() } as unknown as AuditLogsProvider,
  );
}

async function seedBusiness(id: string, name: string) {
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

/** Invite someone to a business, as `createInvitation` would: a placeholder account and member. */
async function seedInvitation(
  auth0UserId: string,
  auth0UserCreated: boolean,
  {
    placeholderUserId = PLACEHOLDER_USER_ID,
    businessId = SECOND_BUSINESS_ID,
    token = TOKEN,
  }: { placeholderUserId?: string; businessId?: string; token?: string } = {},
) {
  await ensureUserAccount(pool, placeholderUserId);
  await pool.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     VALUES ($1, $2, 'accountant')`,
    [placeholderUserId, businessId],
  );
  const {
    rows: [invitation],
  } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.invitations
       (user_id, business_id, email, role_id, token_hash, auth0_user_created, auth0_user_id, expires_at)
     VALUES ($1, $2, $3, 'accountant', $4, $5, $6, now() + interval '1 day')
     RETURNING id`,
    [
      placeholderUserId,
      businessId,
      INVITEE_EMAIL,
      createHash('sha256').update(token).digest('hex'),
      auth0UserCreated,
      auth0UserId,
    ],
  );
  return invitation.id;
}

async function getSecondBusinessMembers() {
  const { rows } = await pool.query<{ user_id: string; auth0_user_id: string | null }>(
    `SELECT bu.user_id, ua.auth0_user_id
     FROM accounter_schema.business_users bu
     JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
     WHERE bu.business_id = $1
     ORDER BY bu.user_id`,
    [SECOND_BUSINESS_ID],
  );
  return rows;
}

async function getAccounts(ids: string[]) {
  const { rows } = await pool.query<{ id: string; auth0_user_id: string | null }>(
    `SELECT id, auth0_user_id FROM accounter_schema.user_accounts
     WHERE id = ANY($1)
     ORDER BY id`,
    [ids],
  );
  return rows;
}

const TEST_ACCOUNT_IDS = [PLACEHOLDER_USER_ID, OTHER_PLACEHOLDER_USER_ID, FORMER_MEMBER_USER_ID];

async function cleanup() {
  // Invitations cascade with their business_users row.
  await pool.query('DELETE FROM accounter_schema.business_users WHERE business_id = ANY($1)', [
    [SECOND_BUSINESS_ID, THIRD_BUSINESS_ID],
  ]);
  // Accounts outlive their memberships: drop the ones the tests create.
  await pool.query('DELETE FROM accounter_schema.user_accounts WHERE id = ANY($1)', [
    TEST_ACCOUNT_IDS,
  ]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);

  await seedBusiness(FIRST_BUSINESS_ID, 'accept-invitations-integration-first');
  await seedBusiness(SECOND_BUSINESS_ID, 'accept-invitations-integration-second');
  await seedBusiness(THIRD_BUSINESS_ID, 'accept-invitations-integration-third');
  await ensureUserAccount(pool, EXISTING_USER_ID, EXISTING_AUTH0_USER_ID);
  await pool.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     VALUES ($1, $2, 'accountant')
     ON CONFLICT (user_id, business_id) DO NOTHING`,
    [EXISTING_USER_ID, FIRST_BUSINESS_ID],
  );
});

afterAll(async () => {
  await cleanup();
  for (const id of [FIRST_BUSINESS_ID, SECOND_BUSINESS_ID, THIRD_BUSINESS_ID]) {
    // business_users rows cascade with businesses_admin.
    await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
  }
  await pool.query('DELETE FROM accounter_schema.user_accounts WHERE id = $1', [EXISTING_USER_ID]);
  // Do NOT close the shared pool here — it is shared with other concurrently-running suites.
});

beforeEach(async () => {
  vi.resetAllMocks();
  auth0.isUnusedInvitationUser.mockResolvedValue(true);
  await cleanup();
});

describe('AcceptInvitationsProvider (integration): existing member invited to a second business', () => {
  it('adds the membership, retires the placeholder and leaves the existing Auth0 user alone', async () => {
    // A real account in use, not an invitation placeholder.
    auth0.isUnusedInvitationUser.mockResolvedValue(false);
    const invitationId = await seedInvitation(EXISTING_AUTH0_USER_ID, false);

    const result = await createProvider().acceptInvitation(
      TOKEN,
      EXISTING_AUTH0_USER_ID,
      INVITEE_EMAIL,
    );

    expect(result).toEqual({
      success: true,
      businessId: SECOND_BUSINESS_ID,
      roleId: 'accountant',
    });
    expect(await getSecondBusinessMembers()).toEqual([
      { user_id: EXISTING_USER_ID, auth0_user_id: EXISTING_AUTH0_USER_ID },
    ]);

    const {
      rows: [invitation],
    } = await pool.query<{ user_id: string; accepted_at: Date | null }>(
      'SELECT user_id, accepted_at FROM accounter_schema.invitations WHERE id = $1',
      [invitationId],
    );
    expect(invitation.user_id).toBe(EXISTING_USER_ID);
    expect(invitation.accepted_at).not.toBeNull();
    // The placeholder's account went with its membership.
    expect(await getAccounts([PLACEHOLDER_USER_ID])).toEqual([]);

    expect(auth0.unblockUser).not.toHaveBeenCalled();
    expect(auth0.deleteUser).not.toHaveBeenCalled();
  });

  it('rejects a call without an authenticated user and changes nothing', async () => {
    const invitationId = await seedInvitation(EXISTING_AUTH0_USER_ID, false);

    await expect(
      createProvider().acceptInvitation(TOKEN, null as unknown as string, null),
    ).rejects.toMatchObject({ extensions: { code: 'TOKEN_INVALID' } });

    expect(await getSecondBusinessMembers()).toEqual([
      { user_id: PLACEHOLDER_USER_ID, auth0_user_id: null },
    ]);
    const {
      rows: [invitation],
    } = await pool.query<{ user_id: string; accepted_at: Date | null }>(
      'SELECT user_id, accepted_at FROM accounter_schema.invitations WHERE id = $1',
      [invitationId],
    );
    expect(invitation).toEqual({ user_id: PLACEHOLDER_USER_ID, accepted_at: null });
    expect(auth0.unblockUser).not.toHaveBeenCalled();
    expect(auth0.deleteUser).not.toHaveBeenCalled();
  });

  it('removes an unused placeholder Auth0 user the invitation created', async () => {
    await seedInvitation(PLACEHOLDER_AUTH0_USER_ID, true);

    await createProvider().acceptInvitation(TOKEN, EXISTING_AUTH0_USER_ID, INVITEE_EMAIL);

    expect(await getSecondBusinessMembers()).toEqual([
      { user_id: EXISTING_USER_ID, auth0_user_id: EXISTING_AUTH0_USER_ID },
    ]);
    expect(auth0.isUnusedInvitationUser).toHaveBeenCalledWith(PLACEHOLDER_AUTH0_USER_ID);
    expect(auth0.deleteUser).toHaveBeenCalledWith(PLACEHOLDER_AUTH0_USER_ID);
    expect(auth0.unblockUser).not.toHaveBeenCalled();
  });
});

describe('AcceptInvitationsProvider (integration): one account per Auth0 user', () => {
  it('keeps the id of someone removed from every business when they are invited back', async () => {
    await ensureUserAccount(pool, FORMER_MEMBER_USER_ID, FORMER_MEMBER_AUTH0_USER_ID);
    await seedInvitation(FORMER_MEMBER_AUTH0_USER_ID, false);

    await createProvider().acceptInvitation(TOKEN, FORMER_MEMBER_AUTH0_USER_ID, INVITEE_EMAIL);

    expect(await getSecondBusinessMembers()).toEqual([
      { user_id: FORMER_MEMBER_USER_ID, auth0_user_id: FORMER_MEMBER_AUTH0_USER_ID },
    ]);
    expect(await getAccounts([PLACEHOLDER_USER_ID, FORMER_MEMBER_USER_ID])).toEqual([
      { id: FORMER_MEMBER_USER_ID, auth0_user_id: FORMER_MEMBER_AUTH0_USER_ID },
    ]);
  });

  it('ends with one account when a new user accepts two invitations at once', async () => {
    // Both invitations went to the same new Auth0 user, which has no account yet.
    await seedInvitation(NEW_AUTH0_USER_ID, true);
    await seedInvitation(NEW_AUTH0_USER_ID, false, {
      placeholderUserId: OTHER_PLACEHOLDER_USER_ID,
      businessId: THIRD_BUSINESS_ID,
      token: OTHER_TOKEN,
    });

    // Unblocking the Auth0 user happens inside the acceptance transaction, after the account
    // lookup and link. Holding it there leaves the other acceptance time to look the account up
    // before this one commits, which is the race the per-subject lock closes.
    auth0.unblockUser.mockImplementation(() => new Promise(resolve => setTimeout(resolve, 300)));

    await Promise.all([
      createProvider().acceptInvitation(TOKEN, NEW_AUTH0_USER_ID, INVITEE_EMAIL),
      createProvider().acceptInvitation(OTHER_TOKEN, NEW_AUTH0_USER_ID, INVITEE_EMAIL),
    ]);

    // Whichever acceptance ran first linked its placeholder; the other joined that account.
    const accounts = await getAccounts([PLACEHOLDER_USER_ID, OTHER_PLACEHOLDER_USER_ID]);
    expect(accounts).toEqual([{ id: expect.any(String), auth0_user_id: NEW_AUTH0_USER_ID }]);
    const { rows: memberships } = await pool.query<{ user_id: string; business_id: string }>(
      `SELECT user_id, business_id FROM accounter_schema.business_users
       WHERE business_id = ANY($1)
       ORDER BY business_id`,
      [[SECOND_BUSINESS_ID, THIRD_BUSINESS_ID]],
    );
    expect(memberships).toEqual([
      { user_id: accounts[0].id, business_id: THIRD_BUSINESS_ID },
      { user_id: accounts[0].id, business_id: SECOND_BUSINESS_ID },
    ]);
  });
});
