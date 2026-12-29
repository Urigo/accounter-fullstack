import { GraphQLError } from 'graphql';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import {
  dropRlsRole,
  ensureRlsRole,
  RLS_TEST_ROLE,
} from '../../../../__tests__/helpers/rls-role.js';
import { ensureUserAccount } from '../../../../__tests__/helpers/seed-helpers.js';
import { testDbConfig } from '../../../../__tests__/helpers/test-db-config.js';
import { pgTypeParsers } from '../../../../shared/helpers/pg-type-parsers.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { SuperAdminProvider } from '../../../auth/providers/super-admin.provider.js';
import { AdminTenantsProvider } from '../admin-tenants.provider.js';

// Two tenants. The super-admin is a member of OWN_TENANT only, so OTHER_TENANT is out of the
// read scope that row-level security gives their requests.
const OWN_TENANT = '00000000-0000-0000-0000-000000005350';
const OTHER_TENANT = '00000000-0000-0000-0000-000000005351';
const OWN_NAME = 'admin-tenants-test-own';
const OTHER_NAME = 'admin-tenants-test-other';

const SUPER_ADMIN_USER = '00000000-0000-4000-8000-000000005350';
const SUPER_ADMIN_AUTH0 = 'auth0|admin-tenants-super-admin';
const OTHER_OWNER_USER = '00000000-0000-4000-8000-000000005351';
const OTHER_OWNER_AUTH0 = 'auth0|admin-tenants-other-owner';
const INVITEE_USER = '00000000-0000-4000-8000-000000005352';
const INVITEE_EMAIL = 'admin-tenants-invitee@example.com';

let pool: Pool;
/** Connections that run as a non-superuser role, so the tables' RLS policies actually apply. */
let rlsPool: Pool;
const dbClients: TenantAwareDBClient[] = [];

/** One request by the super-admin, acting for their own tenant, over the RLS-bound pool. */
function createDbClient(): TenantAwareDBClient {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'jwt' as const,
        token: 'test-token',
        tenant: { businessId: OWN_TENANT },
        user: {
          userId: SUPER_ADMIN_USER,
          auth0UserId: SUPER_ADMIN_AUTH0,
          email: '',
          roleId: 'business_owner',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const client = new TenantAwareDBClient(new DBProvider(rlsPool), authContextProvider);
  dbClients.push(client);
  return client;
}

function createProvider(db: TenantAwareDBClient, isSuperAdmin = true) {
  const superAdmin = {
    requireSuperAdmin: async () => {
      if (!isSuperAdmin) {
        throw new GraphQLError('Super-admin access required', {
          extensions: { code: 'FORBIDDEN' },
        });
      }
      return { userId: SUPER_ADMIN_USER, auth0UserId: SUPER_ADMIN_AUTH0 };
    },
  } as unknown as SuperAdminProvider;
  return new AdminTenantsProvider(db, superAdmin);
}

async function seedTenant(id: string, name: string, registrationDate: string) {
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
    `INSERT INTO accounter_schema.businesses_admin (id, owner_id, registration_date)
     VALUES ($1, $1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [id, registrationDate],
  );
  // A tenant's business owns itself, as bootstrapNewClient leaves it: that is what puts its row in
  // its own read scope.
  await pool.query(
    'UPDATE accounter_schema.financial_entities SET owner_id = id WHERE id = $1',
    [id],
  );
}

async function removeTenants() {
  // Invitations cascade with their business_users row, which cascades with businesses_admin.
  await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = ANY($1)', [
    [OWN_TENANT, OTHER_TENANT],
  ]);
  // The business entity owns itself through a key on businesses: undo that before deleting.
  await pool.query(
    'UPDATE accounter_schema.financial_entities SET owner_id = NULL WHERE id = ANY($1)',
    [[OWN_TENANT, OTHER_TENANT]],
  );
  for (const id of [OWN_TENANT, OTHER_TENANT]) {
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
  }
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await removeTenants();

  await seedTenant(OWN_TENANT, OWN_NAME, '2024-01-01');
  await seedTenant(OTHER_TENANT, OTHER_NAME, '2025-03-01');
  await ensureUserAccount(pool, SUPER_ADMIN_USER, SUPER_ADMIN_AUTH0);
  await ensureUserAccount(pool, OTHER_OWNER_USER, OTHER_OWNER_AUTH0);
  await ensureUserAccount(pool, INVITEE_USER);
  await pool.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     VALUES
       ($1, $2, 'business_owner'),
       ($3, $4, 'business_owner'),
       ($5, $4, 'accountant')`,
    [SUPER_ADMIN_USER, OWN_TENANT, OTHER_OWNER_USER, OTHER_TENANT, INVITEE_USER],
  );
  await pool.query(
    `INSERT INTO accounter_schema.invitations
       (business_id, email, role_id, expires_at, token_hash, user_id)
     VALUES ($1, $2, 'accountant', now() + interval '7 days', 'admin-tenants-test-token', $3)`,
    [OTHER_TENANT, INVITEE_EMAIL, INVITEE_USER],
  );

  await ensureRlsRole(pool, {
    grants: [
      'business_users',
      'user_accounts',
      'invitations',
      'businesses_admin',
      'financial_entities',
      'businesses',
    ].map(table => ({ table, privileges: 'SELECT' })),
  });
  // A superuser may SET ROLE to anyone, so every connection of this pool drops to the RLS role
  // before its first statement (pg runs a client's queries in order).
  rlsPool = new Pool({ ...testDbConfig, max: 2, types: pgTypeParsers });
  rlsPool.on('connect', client => {
    void client.query(`SET ROLE ${RLS_TEST_ROLE}`);
  });
});

afterAll(async () => {
  await Promise.all(dbClients.splice(0).map(client => client.dispose()));
  await rlsPool?.end();
  await dropRlsRole(pool);
  await removeTenants();
  // Do NOT close the shared pool here — it is shared with other concurrently-running suites.
});

const visibleAdminBusinessIds = async (db: TenantAwareDBClient) =>
  (
    await db.query<{ id: string }>(
      'SELECT id FROM accounter_schema.businesses_admin WHERE id = ANY($1)',
      [[OWN_TENANT, OTHER_TENANT]],
    )
  ).rows.map(row => row.id);

describe('AdminTenantsProvider.listTenants under row-level security', () => {
  it('starts from a scope that hides the other tenant', async () => {
    expect(await visibleAdminBusinessIds(createDbClient())).toEqual([OWN_TENANT]);
  });

  it('lists tenants the super-admin is not a member of, with their members and invitation', async () => {
    const tenants = await createProvider(createDbClient()).listTenants();
    const byId = new Map(tenants.map(tenant => [tenant.id, tenant]));

    expect(byId.get(OWN_TENANT)).toMatchObject({
      name: OWN_NAME,
      country: 'ISR',
      registration_date: '2024-01-01',
      member_count: 1,
      pending_invitation_count: 0,
      viewer_is_member: true,
      invitation_email: null,
    });
    expect(byId.get(OTHER_TENANT)).toMatchObject({
      name: OTHER_NAME,
      registration_date: '2025-03-01',
      // The invitee's placeholder membership has no Auth0 id yet, so it is not counted.
      member_count: 1,
      pending_invitation_count: 1,
      viewer_is_member: false,
      invitation_email: INVITEE_EMAIL,
      invitation_role_id: 'accountant',
      invitation_accepted_at: null,
    });
  });

  it('leaves the rest of the request in the caller’s own scope', async () => {
    const db = createDbClient();
    await createProvider(db).listTenants();
    expect(await visibleAdminBusinessIds(db)).toEqual([OWN_TENANT]);

    // Inside a caller's transaction the listing runs in a savepoint, which keeps a setting on
    // release: the provider has to put the scope back itself.
    const inside = await db.transaction(async () => {
      await createProvider(db).listTenants();
      return visibleAdminBusinessIds(db);
    });
    expect(inside).toEqual([OWN_TENANT]);
  });

  it('refuses anyone who is not a super-admin, before reading anything', async () => {
    const db = createDbClient();
    await expect(createProvider(db, false).listTenants()).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
  });
});
