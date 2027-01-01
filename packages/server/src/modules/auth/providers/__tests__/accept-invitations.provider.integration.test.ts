import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { hashSecret, newSecret } from '../../../../auth/secrets.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import type { CallerIdentity } from '../../helpers/caller-email.helper.js';
import { AcceptInvitationsProvider } from '../accept-invitations.provider.js';
import { UserAccountsProvider, type ProvenLogin } from '../user-accounts.provider.js';

const BUSINESS_IDS = [randomUUID(), randomUUID()];
const [BUSINESS_ID, OTHER_BUSINESS_ID] = BUSINESS_IDS;

let pool: Pool;
let accounts: UserAccountsProvider;
/** Accounts that have no address to find them by. */
const withoutAddress: string[] = [];

const createProvider = () =>
  new AcceptInvitationsProvider(new DBProvider(pool), new AuditLogsProvider({} as never), accounts);

const newEmail = () => `${randomUUID()}@acceptance.test`;

const FROM = { ipAddress: null, userAgent: null };
const byLink = (email: string): ProvenLogin => ({
  provider: 'EMAIL',
  subject: email,
  email,
  emailProof: 'CURRENT',
});

/** Someone who is signed in. */
async function signedIn(email = newEmail()): Promise<CallerIdentity & { email: string }> {
  const opened = await accounts.open(byLink(email), FROM);
  return { userId: opened!.userId, email };
}

/** Someone whose account has only a passkey left, or a login whose address may not be theirs. */
async function signedInWithoutAddress(unconfirmed?: string): Promise<CallerIdentity> {
  const userId = randomUUID();
  withoutAddress.push(userId);
  await pool.query(
    'INSERT INTO accounter_schema.user_accounts (id, opened_at) VALUES ($1, NOW())',
    [userId],
  );
  if (unconfirmed) {
    await pool.query(
      `INSERT INTO accounter_schema.user_identities
         (user_id, provider, subject, email, email_confirmed)
       VALUES ($1, 'GOOGLE', $2, $3, FALSE)`,
      [userId, randomUUID(), unconfirmed],
    );
  }
  return { userId, email: null };
}

/** Invites `email`, with the placeholder member that `InvitationsProvider` makes. */
async function invite(
  email: string,
  {
    businessId = BUSINESS_ID,
    expired = false,
    roleId = 'accountant',
  }: { businessId?: string; expired?: boolean; roleId?: string } = {},
) {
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
       (user_id, business_id, email, role_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, NOW() + $6::interval)
     RETURNING id`,
    [placeholderId, businessId, email, roleId, hashSecret(token), expired ? '-1 day' : '1 day'],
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
    `SELECT id FROM accounter_schema.user_accounts WHERE email LIKE '%@acceptance.test'`,
  );
  const ids = [...rows.map(({ id }) => id), ...withoutAddress];
  await pool.query('DELETE FROM accounter_schema.audit_logs WHERE user_id = ANY($1)', [ids]);
  await pool.query('DELETE FROM accounter_schema.user_accounts WHERE id = ANY($1)', [ids]);
  // The pool is shared with the suites that run at the same time, and stays open.
});

beforeEach(cleanup);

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

  it('refuses an account without an address that is certainly theirs', async () => {
    const email = newEmail();
    const { token, placeholderId } = await invite(email);
    for (const caller of [await signedInWithoutAddress(), await signedInWithoutAddress(email)]) {
      expect(await codeOf(createProvider().acceptInvitation(token, caller))).toBe(
        'EMAIL_NOT_VERIFIED',
      );
    }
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

  it('takes two invitations of one person at once', async () => {
    const caller = await signedIn();
    const invitations = [
      await invite(caller.email),
      await invite(caller.email, { businessId: OTHER_BUSINESS_ID }),
    ];
    await Promise.all(
      invitations.map(({ token }) => createProvider().acceptInvitation(token, caller)),
    );
    expect(await membersOf()).toEqual([caller.userId]);
    expect(await membersOf(OTHER_BUSINESS_ID)).toEqual([caller.userId]);
  });
});

describe('claiming an invitation without its link', () => {
  it('takes the address as proof, and records that', async () => {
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
    const elsewhere = newEmail();
    const ofSomeoneElse = await invite(elsewhere);
    const withoutAny = await signedInWithoutAddress();
    const withUnconfirmed = await signedInWithoutAddress(elsewhere);

    const refusals = await Promise.all(
      [
        provider.claimInvitation(accepted.id, caller),
        provider.claimInvitation(expired.id, caller),
        provider.claimInvitation(ofSomeoneElse.id, caller),
        provider.claimInvitation(randomUUID(), caller),
        provider.claimInvitation(ofSomeoneElse.id, withoutAny),
        provider.claimInvitation(ofSomeoneElse.id, withUnconfirmed),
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

describe('an invitation that carries a role the application never grants', () => {
  it('is not accepted, with its link or without, and stays as it was', async () => {
    // No invitation is created with such a role: this one is written straight into the table.
    const caller = await signedIn();
    const { id, token, placeholderId } = await invite(caller.email, { roleId: 'demo_viewer' });
    const provider = createProvider();
    for (const attempt of [
      () => provider.acceptInvitation(token, caller),
      () => provider.claimInvitation(id, caller),
    ]) {
      await expect(attempt()).rejects.toMatchObject({
        message: 'The role demo_viewer cannot be granted through the application',
      });
    }
    expect(await membersOf()).toEqual([placeholderId]);
    expect(await howAccepted(id)).toEqual([]);
    expect(await provider.hasPendingInvitation([caller.email])).toBe(true);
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
