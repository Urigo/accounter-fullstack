import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { hashSecret, newSecret } from '../../../../auth/secrets.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import type { CallerIdentity } from '../../helpers/caller-email.helper.js';
import { AcceptInvitationsProvider } from '../accept-invitations.provider.js';
import type { Auth0ManagementProvider } from '../auth0-management.provider.js';
import { UserAccountsProvider, type ProvenLogin } from '../user-accounts.provider.js';

const BUSINESS_IDS = [randomUUID(), randomUUID()];
const [BUSINESS_ID, OTHER_BUSINESS_ID] = BUSINESS_IDS;

let pool: Pool;
let accounts: UserAccountsProvider;
/** Accounts whose address does not say that they are of this file. */
const formerIds: string[] = [];

const auth0 = { deleteInvitationUser: vi.fn(), getUserEmailById: vi.fn() };

const createProvider = () =>
  new AcceptInvitationsProvider(
    new DBProvider(pool),
    auth0 as unknown as Auth0ManagementProvider,
    new AuditLogsProvider({} as never),
    accounts,
  );

const newEmail = () => `${randomUUID()}@acceptance.test`;

const FROM = { ipAddress: null, userAgent: null };
const byLink = (email: string): ProvenLogin => ({
  provider: 'EMAIL',
  subject: email,
  email,
  emailProof: 'CURRENT',
});

type Signed = CallerIdentity & { userId: string; email: string };

/** Someone with an account here, signed in without Auth0. */
async function signedIn(email = newEmail()): Promise<Signed> {
  const opened = await accounts.open(byLink(email), FROM);
  return { userId: opened!.userId, auth0UserId: null, email, emailVerified: true };
}

/** Someone who signed in with Auth0 and was never here, with a password unless said otherwise. */
const newWithAuth0 = (email: string, connection = 'auth0') => ({
  userId: null,
  auth0UserId: `${connection}|acceptance-${randomUUID()}`,
  email,
  emailVerified: true,
});

/** Invites `email`, with the placeholder member that `InvitationsProvider` makes. */
async function invite(
  email: string,
  options: { businessId?: string; auth0UserId?: string; expired?: boolean } = {},
) {
  const { businessId = BUSINESS_ID, auth0UserId = null, expired = false } = options;
  const placeholderId = randomUUID();
  const token = newSecret();
  await pool.query('INSERT INTO accounter_schema.user_accounts (id) VALUES ($1)', [placeholderId]);
  await pool.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     VALUES ($1, $2, 'accountant')`,
    [placeholderId, businessId],
  );
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.invitations
       (user_id, business_id, email, role_id, token_hash, auth0_user_id, expires_at)
     VALUES ($1, $2, $3, 'accountant', $4, $5, NOW() + $6::interval)
     RETURNING id`,
    [placeholderId, businessId, email, hashSecret(token), auth0UserId, expired ? '-1 day' : '1 day'],
  );
  return { id: rows[0].id, token, placeholderId };
}

async function membersOf(businessId = BUSINESS_ID): Promise<string[]> {
  const { rows } = await pool.query<{ user_id: string }>(
    'SELECT user_id FROM accounter_schema.business_users WHERE business_id = $1',
    [businessId],
  );
  return rows.map(row => row.user_id);
}

async function accountExists(userId: string): Promise<boolean> {
  return (await accounts.get(userId)) !== null;
}

async function howAccepted(invitationId: string) {
  const { rows } = await pool.query<{ user_id: string; method: string }>(
    `SELECT user_id, details ->> 'method' AS method FROM accounter_schema.audit_logs
     WHERE action = 'INVITATION_ACCEPTED' AND entity_id = $1`,
    [invitationId],
  );
  return rows;
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'accepted',
    error => error.extensions?.code ?? error,
  );

async function cleanup() {
  await pool.query('DELETE FROM accounter_schema.audit_logs WHERE business_id = ANY($1)', [
    BUSINESS_IDS,
  ]);
  await pool.query('DELETE FROM accounter_schema.business_users WHERE business_id = ANY($1)', [
    BUSINESS_IDS,
  ]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  accounts = new UserAccountsProvider(new DBProvider(pool));
  for (const id of BUSINESS_IDS) {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name, type) VALUES ($1, $2, 'business')`,
      [id, `acceptance ${id}`],
    );
    await pool.query(
      `INSERT INTO accounter_schema.businesses (id, owner_id, country) VALUES ($1, $1, 'ISR')`,
      [id],
    );
    await pool.query(
      'INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES ($1, $1)',
      [id],
    );
  }
});

afterAll(async () => {
  await cleanup();
  for (const table of ['businesses_admin', 'businesses', 'financial_entities']) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE id = ANY($1)`, [BUSINESS_IDS]);
  }
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM accounter_schema.user_accounts
     WHERE email LIKE '%@acceptance.test' OR auth0_user_id LIKE '%|acceptance-%'`,
  );
  const ids = [...rows.map(({ id }) => id), ...formerIds];
  await pool.query('DELETE FROM accounter_schema.audit_logs WHERE user_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM accounter_schema.user_accounts WHERE id = ANY($1)', [ids]);
  // The pool is shared with the suites that run at the same time, and stays open.
});

beforeEach(async () => {
  vi.resetAllMocks();
  await cleanup();
});

describe('accepting an invitation with its link', () => {
  it('makes the person a member with the account they have', async () => {
    const caller = await signedIn();
    const invitation = await invite(caller.email);

    await expect(createProvider().acceptInvitation(invitation.token, caller)).resolves.toEqual({
      success: true,
      businessId: BUSINESS_ID,
      roleId: 'accountant',
    });

    expect(await membersOf()).toEqual([caller.userId]);
    expect(await accountExists(invitation.placeholderId)).toBe(false);
    expect(await howAccepted(invitation.id)).toEqual([
      { user_id: caller.userId, method: 'token' },
    ]);
    expect(auth0.deleteInvitationUser).not.toHaveBeenCalled();
  });

  it('takes any address that is certainly theirs, not only the main one', async () => {
    const [caller, second] = [await signedIn(), newEmail()];
    const { token } = await invite(second);
    expect(await codeOf(createProvider().acceptInvitation(token, caller))).toBe(
      'INVITATION_EMAIL_MISMATCH',
    );
    await accounts.add(caller.userId, byLink(second), FROM);
    await createProvider().acceptInvitation(token, caller);
    expect(await membersOf()).toEqual([caller.userId]);
  });

  it('gives an account to someone who came with Auth0 for the first time', async () => {
    const caller = newWithAuth0(newEmail());
    const { token } = await invite(caller.email);
    await createProvider().acceptInvitation(token, caller);
    const [userId] = await membersOf();
    expect(await accounts.get(userId)).toMatchObject({
      // Auth0 only says that the address was theirs once, so no other login finds them by it.
      email: null,
      auth0_user_id: caller.auth0UserId,
    });
    await expect(accounts.open(byLink(caller.email), FROM)).resolves.not.toMatchObject({ userId });
  });

  it('finds the account of someone who was removed from every business', async () => {
    const former = await signedIn(`${randomUUID()}@gmail.com`);
    formerIds.push(former.userId);
    const { token } = await invite(former.email);
    await createProvider().acceptInvitation(token, newWithAuth0(former.email, 'google-oauth2'));
    expect(await membersOf()).toEqual([former.userId]);
  });

  it('does not take a new Auth0 login for the person who has its address here', async () => {
    const owner = await signedIn();
    const { token } = await invite(owner.email);
    await createProvider().acceptInvitation(token, newWithAuth0(owner.email));
    expect(await membersOf()).not.toContain(owner.userId);
  });

  it('reads the address from Auth0 when its token has none', async () => {
    const email = newEmail();
    const { token } = await invite(email);
    auth0.getUserEmailById.mockResolvedValue({ email, emailVerified: true });
    const caller = { ...newWithAuth0(email), email: null, emailVerified: false };
    await createProvider().acceptInvitation(token, caller);
    expect(await membersOf()).toHaveLength(1);
  });

  it('refuses another address than the invited one, and names both', async () => {
    const [invited, caller] = [newEmail(), await signedIn()];
    const { token, placeholderId } = await invite(invited);
    await expect(createProvider().acceptInvitation(token, caller)).rejects.toMatchObject({
      extensions: {
        code: 'INVITATION_EMAIL_MISMATCH',
        invitedEmail: invited,
        signedInEmail: caller.email,
      },
    });
    expect(await membersOf()).toEqual([placeholderId]);
  });

  it('refuses an address nobody verified', async () => {
    const email = newEmail();
    const { token, placeholderId } = await invite(email);
    const caller = { ...newWithAuth0(email), emailVerified: false };
    await expect(createProvider().acceptInvitation(token, caller)).rejects.toMatchObject({
      extensions: { code: 'EMAIL_NOT_VERIFIED', signedInEmail: email },
    });
    expect(await membersOf()).toEqual([placeholderId]);
  });

  it('says what is wrong with a link that does not work', async () => {
    const caller = await signedIn();
    const { token } = await invite(caller.email);
    const provider = createProvider();
    await provider.acceptInvitation(token, caller);
    expect(await codeOf(provider.acceptInvitation(token, caller))).toBe('TOKEN_ALREADY_USED');

    const expired = await invite(caller.email, { businessId: OTHER_BUSINESS_ID, expired: true });
    expect(await codeOf(provider.acceptInvitation(expired.token, caller))).toBe('TOKEN_EXPIRED');
    expect(await codeOf(provider.acceptInvitation('unknown', caller))).toBe('TOKEN_INVALID');
  });

  it('leaves the invitation alone for someone who is already a member', async () => {
    const caller = await signedIn();
    const provider = createProvider();
    await provider.acceptInvitation((await invite(caller.email)).token, caller);
    const second = await invite(caller.email);
    expect(await codeOf(provider.acceptInvitation(second.token, caller))).toBe('ALREADY_A_MEMBER');
    expect((await membersOf()).sort()).toEqual([caller.userId, second.placeholderId].sort());
  });

  it('is accepted once when it is accepted twice at the same time', async () => {
    const caller = await signedIn();
    const { token } = await invite(caller.email);
    const codes = await Promise.all(
      [1, 2].map(() => codeOf(createProvider().acceptInvitation(token, caller))),
    );
    expect(codes.sort()).toEqual(['TOKEN_ALREADY_USED', 'accepted']);
    expect(await membersOf()).toEqual([caller.userId]);
  });

  it('opens one account for a new person who accepts two invitations at once', async () => {
    const caller = newWithAuth0(newEmail());
    const invitations = [
      await invite(caller.email),
      await invite(caller.email, { businessId: OTHER_BUSINESS_ID }),
    ];
    await Promise.all(
      invitations.map(({ token }) => createProvider().acceptInvitation(token, caller)),
    );
    const members = await membersOf();
    expect(members).toHaveLength(1);
    expect(await membersOf(OTHER_BUSINESS_ID)).toEqual(members);
  });

  it('cleans up in Auth0 only once the person is a member, whatever comes of it', async () => {
    const caller = await signedIn();
    const { token } = await invite(caller.email, { auth0UserId: 'auth0|invited' });
    let membersMeanwhile: string[] = [];
    auth0.deleteInvitationUser.mockImplementation(async () => {
      membersMeanwhile = await membersOf();
      throw new Error('Auth0 is down');
    });
    expect(await codeOf(createProvider().acceptInvitation(token, caller))).toBe('accepted');
    expect(auth0.deleteInvitationUser).toHaveBeenCalledExactlyOnceWith('auth0|invited');
    expect(membersMeanwhile).toEqual([caller.userId]);
  });
});

describe('claiming an invitation without its link', () => {
  it('takes the verified address as proof, and records that', async () => {
    const caller = await signedIn();
    const { id } = await invite(caller.email.toUpperCase());
    await createProvider().claimInvitation(id, caller);
    expect(await membersOf()).toEqual([caller.userId]);
    expect(await howAccepted(id)).toEqual([{ user_id: caller.userId, method: 'verified_email' }]);
  });

  it('takes the second address of a person too', async () => {
    const [caller, second] = [await signedIn(), newEmail()];
    await accounts.add(caller.userId, byLink(second), FROM);
    const { id } = await invite(second);
    await createProvider().claimInvitation(id, caller);
    expect(await membersOf()).toEqual([caller.userId]);
  });

  it('refuses everything else in one way, so that nobody can probe for invitations', async () => {
    const caller = await signedIn();
    const provider = createProvider();
    const accepted = await invite(caller.email);
    await provider.claimInvitation(accepted.id, caller);
    const expired = await invite(caller.email, { businessId: OTHER_BUSINESS_ID, expired: true });
    const ofSomeoneElse = await invite(newEmail());

    const refusals = await Promise.all(
      [
        provider.claimInvitation(accepted.id, caller),
        provider.claimInvitation(expired.id, caller),
        provider.claimInvitation(ofSomeoneElse.id, caller),
        provider.claimInvitation(randomUUID(), caller),
        provider.claimInvitation(ofSomeoneElse.id, { ...caller, emailVerified: false }),
        provider.claimInvitation(ofSomeoneElse.id, { ...caller, email: null }),
      ].map(claim => claim.catch(({ message, extensions }) => ({ message, extensions }))),
    );
    for (const refusal of refusals) {
      expect(refusal).toEqual({
        message: 'This invitation is not available for your account',
        extensions: { code: 'TOKEN_INVALID' },
      });
    }
  });
});

describe('whether an address has an open invitation', () => {
  it('says so only while one is open', async () => {
    const [open, expired] = [newEmail(), newEmail()];
    await invite(open);
    await invite(expired, { expired: true });
    const provider = createProvider();
    expect(await provider.hasPendingInvitation([newEmail(), open.toUpperCase()])).toBe(true);
    expect(await provider.hasPendingInvitation([expired, newEmail()])).toBe(false);
    expect(await provider.hasPendingInvitation(['  '])).toBe(false);
    expect(await provider.hasPendingInvitation([])).toBe(false);
  });
});
