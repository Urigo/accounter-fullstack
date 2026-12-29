import type { Pool, PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { dropRlsRole, ensureRlsRole, RLS_TEST_ROLE } from '../../../../__tests__/helpers/rls-role.js';
import { ensureUserAccount } from '../../../../__tests__/helpers/seed-helpers.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { PendingInvitationsProvider } from '../pending-invitations.provider.js';

/**
 * The pending-invitations list is read for a caller linked to no business, so the request has
 * no business context. A deployed server connects as a role that row-level security applies to,
 * and `financial_entities`' policies raise ("No business context set") rather than filter when
 * no business is set. The test pool is a superuser that skips RLS entirely, which hid exactly
 * that: these tests run the provider as a non-superuser role.
 */

let pool: Pool;
let roleClient: PoolClient;

const FIRST_BUSINESS_ID = '00000000-0000-0000-0000-0000000009c0';
const SECOND_BUSINESS_ID = '00000000-0000-0000-0000-0000000009c1';
const FIRST_PLACEHOLDER_USER_ID = '00000000-0000-4000-8000-0000000009d1';
const SECOND_PLACEHOLDER_USER_ID = '00000000-0000-4000-8000-0000000009d2';
const INVITEE_EMAIL = 'pending-invitations-integration@example.com';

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

/** An open invitation, with the placeholder membership `createInvitation` creates beside it. */
async function seedInvitation(
  userId: string,
  businessId: string,
  { email = INVITEE_EMAIL, expiresIn = '1 day', accepted = false } = {},
) {
  await ensureUserAccount(pool, userId);
  await pool.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     VALUES ($1, $2, 'accountant')`,
    [userId, businessId],
  );
  await pool.query(
    `INSERT INTO accounter_schema.invitations
       (user_id, business_id, email, role_id, token_hash, expires_at, accepted_at)
     VALUES ($1, $2, $3, 'accountant', md5(random()::text), now() + $4::interval, $5)`,
    [userId, businessId, email, expiresIn, accepted ? new Date() : null],
  );
}

async function cleanup() {
  // Invitations cascade with their business_users row.
  await pool.query(
    'DELETE FROM accounter_schema.business_users WHERE business_id = ANY($1::uuid[])',
    [[FIRST_BUSINESS_ID, SECOND_BUSINESS_ID]],
  );
}

/** The provider, with every query it makes running as the RLS-bound role. */
function createProvider() {
  const connection = {
    query: roleClient.query.bind(roleClient),
    on: () => undefined,
    off: () => undefined,
    release: () => undefined,
  };
  const asRole = {
    query: roleClient.query.bind(roleClient),
    connect: (done: (error: undefined, client: typeof connection) => void) =>
      done(undefined, connection),
  };
  return new PendingInvitationsProvider(new DBProvider(asRole as unknown as Pool));
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await ensureRlsRole(pool, {
    grants: [
      { table: 'invitations', privileges: 'SELECT' },
      { table: 'financial_entities', privileges: 'SELECT' },
    ],
  });
  await seedBusiness(FIRST_BUSINESS_ID, 'Pending Invitations First Ltd');
  await seedBusiness(SECOND_BUSINESS_ID, 'Pending Invitations Second Ltd');
});

afterAll(async () => {
  await cleanup();
  for (const id of [FIRST_BUSINESS_ID, SECOND_BUSINESS_ID]) {
    await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
  }
  await dropRlsRole(pool);
  // Do NOT close the shared pool here — it is shared with other concurrently-running suites.
});

beforeEach(async () => {
  await cleanup();
  roleClient = await pool.connect();
  await roleClient.query(`SET ROLE ${RLS_TEST_ROLE}`);
});

afterEach(async () => {
  await roleClient.query('RESET ROLE');
  roleClient.release();
});

describe('PendingInvitationsProvider under row-level security', () => {
  it('lists open invitations for every address, with the inviting business names', async () => {
    await seedInvitation(FIRST_PLACEHOLDER_USER_ID, FIRST_BUSINESS_ID);
    await seedInvitation(SECOND_PLACEHOLDER_USER_ID, SECOND_BUSINESS_ID, {
      email: 'the-same-person@example.com',
    });

    const invitations = await createProvider().getPendingInvitationsByVerifiedEmails([
      ' Pending-Invitations-Integration@Example.com ',
      'the-same-person@example.com',
    ]);

    expect(invitations.map(i => [i.businessId, i.businessName]).sort()).toEqual([
      [FIRST_BUSINESS_ID, 'Pending Invitations First Ltd'],
      [SECOND_BUSINESS_ID, 'Pending Invitations Second Ltd'],
    ]);
  });

  it('leaves out accepted, expired and other-recipient invitations', async () => {
    await seedInvitation(FIRST_PLACEHOLDER_USER_ID, FIRST_BUSINESS_ID, { accepted: true });
    await seedInvitation(SECOND_PLACEHOLDER_USER_ID, SECOND_BUSINESS_ID, {
      expiresIn: '-1 day',
    });

    await expect(
      createProvider().getPendingInvitationsByVerifiedEmails([INVITEE_EMAIL]),
    ).resolves.toEqual([]);

    await cleanup();
    await seedInvitation(FIRST_PLACEHOLDER_USER_ID, FIRST_BUSINESS_ID, {
      email: 'somebody-else@example.com',
    });

    await expect(
      createProvider().getPendingInvitationsByVerifiedEmails([INVITEE_EMAIL]),
    ).resolves.toEqual([]);
  });

  it('leaves no business context on the connection', async () => {
    await seedInvitation(FIRST_PLACEHOLDER_USER_ID, FIRST_BUSINESS_ID);

    await createProvider().getPendingInvitationsByVerifiedEmails([INVITEE_EMAIL]);

    const { rows } = await roleClient.query<{ id: string | null; scope: string | null }>(
      `SELECT current_setting('app.current_business_id', true) AS id,
              current_setting('app.current_business_scope', true) AS scope`,
    );
    expect(rows[0].id || null).toBeNull();
    expect(rows[0].scope || null).toBeNull();
  });
});
