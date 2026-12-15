import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../packages/server/src/__tests__/helpers/db-connection.js';
import {
  dropRlsRole,
  ensureRlsRole,
  RLS_TEST_ROLE,
  runAsRlsRole,
} from '../../packages/server/src/__tests__/helpers/rls-role.js';
import { withTestTransaction } from '../../packages/server/src/__tests__/helpers/test-transaction.js';
import {
  AuthContextProvider,
  handleDevBypassAuth,
} from '../../packages/server/src/modules/auth/providers/auth-context.provider.js';
import type { Environment } from '../../packages/server/src/shared/types/index.js';
import {
  legacyOwnerUserId,
  USER_REFERENCES,
  writeTenant,
  type LocalTenantInput,
} from '../local-tenant-db.js';
import { API_KEY_NAME } from '../local-tenant-options.js';

/**
 * `yarn local:tenant` against the test database: what it writes, that a re-run duplicates
 * nothing, that `--rotate-api-key` replaces the key, and that the owner and the key it prints
 * authenticate with the server's own code (`handleDevBypassAuth`, `AuthContextProvider`).
 *
 * Every case runs in a transaction that is rolled back, under a business name of its own.
 * `writeTenant` is the script's body without its BEGIN/COMMIT, so it joins that transaction.
 */

/** A v4 UUID: random, as opposed to the v5 ids derived from names. */
const RANDOM_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Everything the script writes or reads back, for the non-superuser role. */
const TENANT_GRANTS = [
  { table: 'countries', privileges: 'INSERT, SELECT' },
  { table: 'financial_entities', privileges: 'INSERT, UPDATE, SELECT' },
  { table: 'businesses', privileges: 'INSERT, UPDATE, SELECT' },
  { table: 'tax_categories', privileges: 'INSERT, SELECT' },
  { table: 'businesses_admin', privileges: 'INSERT, UPDATE, SELECT' },
  { table: 'business_users', privileges: 'INSERT, SELECT, DELETE' },
  { table: 'api_keys', privileges: 'INSERT, UPDATE, SELECT' },
  { table: 'audit_logs', privileges: 'INSERT, UPDATE, SELECT' },
  // What --rotate-owner moves to the new owner id.
  ...[...new Set(USER_REFERENCES.map(({ table }) => table))]
    .filter(table => table !== 'audit_logs')
    .map(table => ({ table, privileges: 'UPDATE, SELECT' })),
];

const environment = {
  auth0: { domain: 'test.auth0.com', audience: 'test-audience' },
} as unknown as Environment;

let pool: Pool;

beforeAll(async () => {
  pool = await connectTestDb();
  await ensureRlsRole(pool, { grants: TENANT_GRANTS });
  await pool.query(
    `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA accounter_schema TO ${RLS_TEST_ROLE}`,
  );
});

afterAll(async () => {
  if (pool) await dropRlsRole(pool);
  // The pool is shared with the other suites; the global setup closes it.
});

function input(overrides: Partial<LocalTenantInput> = {}): LocalTenantInput {
  return {
    name: `local-tenant test ${randomUUID()}`,
    governmentId: '000000000',
    registrationDate: '2024-01-01',
    rotateApiKey: false,
    rotateOwner: false,
    ...overrides,
  };
}

/** The server's dev-auth lookup of `X-Dev-Auth: <userId>`, on this connection. */
function authenticateDevUser(client: PoolClient, userId: string) {
  return handleDevBypassAuth(
    { query: (text: string, params?: unknown[]) => client.query(text, params) } as never,
    userId,
  );
}

/** The server's API key authentication, on this connection. */
function authenticateApiKey(client: PoolClient, plaintext: string) {
  return new AuthContextProvider(
    environment,
    { authType: 'apiKey', token: plaintext },
    { query: (text: string, params?: unknown[]) => client.query(text, params) } as never,
  ).getAuthContext();
}

async function ownersOf(client: PoolClient, businessId: string) {
  const { rows } = await client.query<{ user_id: string; auth0_user_id: string | null }>(
    `SELECT user_id, auth0_user_id FROM accounter_schema.business_users
     WHERE business_id = $1 AND role_id = 'business_owner'`,
    [businessId],
  );
  return rows;
}

/**
 * Make the tenant's keys older, as a run of the script in an earlier transaction would have left
 * them. Each case is one transaction, where `NOW()` does not move, and `api_keys` requires
 * `revoked_at > created_at`.
 */
async function ageKeys(client: PoolClient, businessId: string): Promise<void> {
  await client.query(
    `UPDATE accounter_schema.api_keys SET created_at = created_at - interval '1 minute'
     WHERE business_id = $1`,
    [businessId],
  );
}

async function activeKeyCount(client: PoolClient, businessId: string): Promise<number> {
  const { rows } = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM accounter_schema.api_keys
     WHERE business_id = $1 AND name = $2 AND revoked_at IS NULL`,
    [businessId, API_KEY_NAME],
  );
  return rows[0].count;
}

/**
 * A pending invitation of an owner, as the app makes one: a placeholder member with no Auth0 user,
 * created a day ago, and the invitation that names it. Returns the placeholder's user id.
 */
async function invitePendingOwner(
  client: PoolClient,
  businessId: string,
  invitedBy: string,
): Promise<string> {
  const invitee = randomUUID();
  await client.query(
    `INSERT INTO accounter_schema.business_users
       (user_id, auth0_user_id, business_id, role_id, created_at)
     VALUES ($1, NULL, $2, 'business_owner', now() - interval '1 day')`,
    [invitee, businessId],
  );
  await client.query(
    `INSERT INTO accounter_schema.invitations
       (business_id, email, role_id, user_id, invited_by_user_id, invited_by_business_id,
        token_hash, expires_at)
     VALUES ($1, $2, 'business_owner', $3, $4, $1, $5, now() + interval '7 days')`,
    [businessId, `${invitee}@example.com`, invitee, invitedBy, randomUUID()],
  );
  return invitee;
}

/**
 * One row of each kind that names the owner: a key to the membership that its delete would null
 * (`employees`), one that would cascade (`user_permission_overrides`), one that would be nulled
 * (`invitations.invited_by_user_id`), and columns with no key at all (`agent_feedback`, the
 * dynamic report threads and comments).
 */
async function seedUserReferences(client: PoolClient, businessId: string, userId: string) {
  const { rows: permissions } = await client.query<{ id: string }>(
    `SELECT id FROM accounter_schema.permissions ORDER BY id LIMIT 1`,
  );
  await client.query(
    `INSERT INTO accounter_schema.user_permission_overrides
       (user_id, business_id, permission_id, grant_type)
     VALUES ($1, $2, $3, 'grant')`,
    [userId, businessId, permissions[0].id],
  );
  await client.query(
    `INSERT INTO accounter_schema.employees (business_id, owner_id, start_work_date, user_id)
     VALUES ($1, $1, '2024-01-01', $2)`,
    [businessId, userId],
  );
  await client.query(
    `INSERT INTO accounter_schema.agent_feedback (owner_id, user_id, kind, summary)
     VALUES ($1, $2, 'IDEA', 'local-tenant test')`,
    [businessId, userId],
  );
  await client.query(
    `INSERT INTO accounter_schema.dynamic_report_templates (owner_id, name, template)
     VALUES ($1, 'local-tenant test', '[]')`,
    [businessId],
  );
  const { rows: threads } = await client.query<{ id: string }>(
    `INSERT INTO accounter_schema.dynamic_report_threads
       (owner_id, template_name, node_id, node_kind, node_label, resolved_by)
     VALUES ($1, 'local-tenant test', 'node', 'leaf', 'Node', $2)
     RETURNING id`,
    [businessId, userId],
  );
  await client.query(
    `INSERT INTO accounter_schema.dynamic_report_comments
       (owner_id, thread_id, author_id, content, from_date, to_date, scope_owner_id)
     VALUES ($1, $2, $3, 'note', '2024-01-01', '2024-12-31', $1)`,
    [businessId, threads[0].id, userId],
  );
  return { invitee: await invitePendingOwner(client, businessId, userId) };
}

/** How many rows of each `USER_REFERENCES` column name `userId` in this business. */
async function referencesTo(client: PoolClient, businessId: string, userId: string) {
  const counts: Record<string, number> = {};
  for (const { table, column, business } of USER_REFERENCES) {
    const { rows } = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM accounter_schema.${table}
       WHERE ${business} = $1 AND ${column} = $2`,
      [businessId, userId],
    );
    counts[`${table}.${column}`] = rows[0].count;
  }
  return counts;
}

describe('yarn local:tenant (writeTenant)', () => {
  it('creates an owner with a random id, and both the owner and the key authenticate', () =>
    withTestTransaction(pool, async client => {
      const result = await writeTenant(client, input());

      expect(result.created).toBe(true);
      expect(result.ownerUserId).toMatch(RANDOM_UUID);
      expect(result.ownerUserId).not.toBe(legacyOwnerUserId(result.businessId));
      expect(result.ownerUserIdIsPredictable).toBe(false);
      expect(await ownersOf(client, result.businessId)).toEqual([
        { user_id: result.ownerUserId, auth0_user_id: null },
      ]);

      const devAuth = await handleDevBypassAuth(
        { query: (text: string, params?: unknown[]) => client.query(text, params) } as never,
        result.ownerUserId,
      );
      expect(devAuth?.tenant).toMatchObject({
        businessId: result.businessId,
        roleId: 'business_owner',
      });

      expect(result.apiKey.plaintext).toMatch(/^[0-9a-f]{128}$/);
      const keyAuth = await authenticateApiKey(client, result.apiKey.plaintext!);
      expect(keyAuth?.authType).toBe('apiKey');
      expect(keyAuth?.tenant.businessId).toBe(result.businessId);
      expect(keyAuth?.user?.roleId).toBe('scraper');
    }));

  it('derives the business id from the name, but not the owner id', () =>
    withTestTransaction(pool, async client => {
      // The name alone must not determine the id: run it twice for one name, rolling the first
      // back, as if on two machines.
      const sameName = input();
      await client.query('SAVEPOINT first_machine');
      const first = await writeTenant(client, sameName);
      await client.query('ROLLBACK TO SAVEPOINT first_machine');
      const second = await writeTenant(client, sameName);

      expect(second.businessId).toBe(first.businessId);
      expect(second.ownerUserId).not.toBe(first.ownerUserId);
    }));

  it('reuses the owner and the key on a re-run, and creates no second of either', () =>
    withTestTransaction(pool, async client => {
      const args = input();
      const first = await writeTenant(client, args);
      const second = await writeTenant(client, args);

      expect(second.created).toBe(false);
      expect(second.businessId).toBe(first.businessId);
      expect(second.ownerUserId).toBe(first.ownerUserId);
      expect(second.apiKey).toMatchObject({ id: first.apiKey.id, plaintext: null });
      expect(second.revokedKeys).toBe(0);
      expect(await ownersOf(client, first.businessId)).toHaveLength(1);
      expect(await activeKeyCount(client, first.businessId)).toBe(1);
    }));

  it('--rotate-api-key revokes the old key, and only the new one authenticates', () =>
    withTestTransaction(pool, async client => {
      const args = input();
      const first = await writeTenant(client, args);
      await ageKeys(client, first.businessId);
      const rotated = await writeTenant(client, { ...args, rotateApiKey: true });

      expect(rotated.revokedKeys).toBe(1);
      expect(rotated.apiKey.id).not.toBe(first.apiKey.id);
      expect(rotated.apiKey.plaintext).toMatch(/^[0-9a-f]{128}$/);
      expect(rotated.ownerUserId).toBe(first.ownerUserId);
      expect(await activeKeyCount(client, first.businessId)).toBe(1);

      expect(await authenticateApiKey(client, first.apiKey.plaintext!)).toBeNull();
      const keyAuth = await authenticateApiKey(client, rotated.apiKey.plaintext!);
      expect(keyAuth?.tenant.businessId).toBe(first.businessId);
    }));

  it('flags a tenant whose owner still has the old name-derived id', () =>
    withTestTransaction(pool, async client => {
      const args = input();
      const { businessId } = await writeTenant(client, args);
      // What an earlier version of the script left behind: the owner under the derived id. It is
      // the oldest owner, so a re-run picks it.
      await client.query(`DELETE FROM accounter_schema.business_users WHERE business_id = $1`, [
        businessId,
      ]);
      await client.query(
        `INSERT INTO accounter_schema.business_users
           (user_id, auth0_user_id, business_id, role_id, created_at)
         VALUES ($1, NULL, $2, 'business_owner', now() - interval '1 day')`,
        [legacyOwnerUserId(businessId), businessId],
      );

      const rerun = await writeTenant(client, args);

      expect(rerun.ownerUserId).toBe(legacyOwnerUserId(businessId));
      expect(rerun.ownerUserIdIsPredictable).toBe(true);
    }));

  it('works on a non-superuser connection, where RLS applies', () =>
    withTestTransaction(pool, async client => {
      const args = input();

      const first = await runAsRlsRole(client, () => writeTenant(client, args));
      const rerun = await runAsRlsRole(client, () => writeTenant(client, args));
      await ageKeys(client, first.businessId);
      const rotated = await runAsRlsRole(client, () =>
        writeTenant(client, { ...args, rotateApiKey: true }),
      );

      expect(first.created).toBe(true);
      expect(rerun.ownerUserId).toBe(first.ownerUserId);
      expect(rerun.apiKey.id).toBe(first.apiKey.id);
      expect(rotated.revokedKeys).toBe(1);
      expect(await ownersOf(client, first.businessId)).toHaveLength(1);
      expect(await activeKeyCount(client, first.businessId)).toBe(1);
    }));

  it('does not take the placeholder member of a pending owner invitation for the owner', () =>
    withTestTransaction(pool, async client => {
      const args = input();
      const first = await writeTenant(client, args);
      // An owner invited through the app: a member with no Auth0 user until they accept, older
      // than the local owner here so that age alone would pick it.
      const invitee = await invitePendingOwner(client, first.businessId, first.ownerUserId);

      const rerun = await writeTenant(client, args);
      expect(rerun.ownerUserId).toBe(first.ownerUserId);

      const rotated = await writeTenant(client, { ...args, rotateOwner: true });
      expect(rotated.replacedOwnerUserId).toBe(first.ownerUserId);
      const { rows } = await client.query<{ user_id: string }>(
        `SELECT user_id FROM accounter_schema.invitations WHERE business_id = $1`,
        [first.businessId],
      );
      expect(rows).toEqual([{ user_id: invitee }]);
    }));

  describe('--rotate-owner', () => {
    it('gives the owner a new random id, moves what the old one held, and retires it', () =>
      withTestTransaction(pool, async client => {
        const args = input();
        const first = await writeTenant(client, args);
        const oldId = first.ownerUserId;
        const { invitee } = await seedUserReferences(client, first.businessId, oldId);
        const before = await referencesTo(client, first.businessId, oldId);

        const rotated = await writeTenant(client, { ...args, rotateOwner: true });

        expect(rotated.created).toBe(false);
        expect(rotated.businessId).toBe(first.businessId);
        expect(rotated.replacedOwnerUserId).toBe(oldId);
        expect(rotated.ownerUserId).toMatch(RANDOM_UUID);
        expect(rotated.ownerUserId).not.toBe(oldId);
        // The new owner, and the pending invitee, untouched.
        const owners = await ownersOf(client, first.businessId);
        expect(owners).toHaveLength(2);
        expect(owners).toEqual(
          expect.arrayContaining([
            { user_id: rotated.ownerUserId, auth0_user_id: null },
            { user_id: invitee, auth0_user_id: null },
          ]),
        );
        // The key is untouched.
        expect(rotated.apiKey).toMatchObject({ id: first.apiKey.id, plaintext: null });

        expect(await authenticateDevUser(client, oldId)).toBeNull();
        expect((await authenticateDevUser(client, rotated.ownerUserId))?.tenant).toMatchObject({
          businessId: first.businessId,
          roleId: 'business_owner',
        });

        // Every reference moved to the new id, the employee's login link included, and none is
        // left on the old one.
        const seeded = Object.fromEntries(
          Object.entries(before).filter(([, count]) => count > 0),
        );
        expect(Object.keys(seeded)).toEqual(
          expect.arrayContaining([
            'audit_logs.user_id',
            'invitations.invited_by_user_id',
            'user_permission_overrides.user_id',
            'employees.user_id',
            'agent_feedback.user_id',
            'dynamic_report_comments.author_id',
            'dynamic_report_threads.resolved_by',
          ]),
        );
        const after = await referencesTo(client, first.businessId, rotated.ownerUserId);
        expect(Object.fromEntries(Object.keys(seeded).map(key => [key, after[key]]))).toEqual(
          seeded,
        );
        expect(
          Object.values(await referencesTo(client, first.businessId, oldId)).every(n => n === 0),
        ).toBe(true);

        // A later plain run keeps the new owner.
        const rerun = await writeTenant(client, args);
        expect(rerun.ownerUserId).toBe(rotated.ownerUserId);
        expect(rerun.replacedOwnerUserId).toBeNull();
      }));

    it('replaces an old name-derived owner id, which is then no longer flagged', () =>
      withTestTransaction(pool, async client => {
        const args = input();
        const { businessId } = await writeTenant(client, args);
        await client.query(`DELETE FROM accounter_schema.business_users WHERE business_id = $1`, [
          businessId,
        ]);
        await client.query(
          `INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
           VALUES ($1, NULL, $2, 'business_owner')`,
          [legacyOwnerUserId(businessId), businessId],
        );

        const rotated = await writeTenant(client, { ...args, rotateOwner: true });

        expect(rotated.replacedOwnerUserId).toBe(legacyOwnerUserId(businessId));
        expect(rotated.ownerUserIdIsPredictable).toBe(false);
        expect(await authenticateDevUser(client, legacyOwnerUserId(businessId))).toBeNull();
      }));

    it('on a new tenant, just creates a random owner', () =>
      withTestTransaction(pool, async client => {
        const result = await writeTenant(client, input({ rotateOwner: true }));

        expect(result.created).toBe(true);
        expect(result.ownerUserId).toMatch(RANDOM_UUID);
        expect(result.replacedOwnerUserId).toBeNull();
      }));

    it('works on a non-superuser connection, where RLS applies', () =>
      withTestTransaction(pool, async client => {
        const args = input();
        const first = await runAsRlsRole(client, () => writeTenant(client, args));
        const rotated = await runAsRlsRole(client, () =>
          writeTenant(client, { ...args, rotateOwner: true }),
        );

        expect(rotated.replacedOwnerUserId).toBe(first.ownerUserId);
        expect(await ownersOf(client, first.businessId)).toEqual([
          { user_id: rotated.ownerUserId, auth0_user_id: null },
        ]);
      }));
  });

  it('USER_REFERENCES names every column that holds a business user id', async () => {
    // Every uuid column of a table that looks like a user id, and every column with a foreign key
    // to business_users.user_id. A new one must be added to USER_REFERENCES (or below, with why),
    // or --rotate-owner would leave it on a retired id.
    const NOT_REFERENCES = new Set([
      // The membership itself, which --rotate-owner inserts and deletes.
      'business_users.user_id',
    ]);
    const { rows } = await pool.query<{ ref: string }>(
      `SELECT c.table_name || '.' || c.column_name AS ref
       FROM information_schema.columns c
       JOIN information_schema.tables t
         ON t.table_schema = c.table_schema AND t.table_name = c.table_name
       WHERE c.table_schema = 'accounter_schema' AND t.table_type = 'BASE TABLE'
         AND c.data_type = 'uuid'
         AND c.column_name ~ '((^|_)user_id|_by|(^|_)author_id)$'
       UNION
       SELECT cl.relname || '.' || a.attname
       FROM pg_constraint k
       JOIN pg_class cl ON cl.oid = k.conrelid
       JOIN LATERAL unnest(k.conkey, k.confkey) AS cols(con, ref) ON true
       JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = cols.con
       JOIN pg_attribute r ON r.attrelid = k.confrelid AND r.attnum = cols.ref
       WHERE k.contype = 'f' AND k.confrelid = 'accounter_schema.business_users'::regclass
         AND r.attname = 'user_id'
       ORDER BY 1`,
    );
    const listed = USER_REFERENCES.map(({ table, column }) => `${table}.${column}`);
    expect(rows.map(({ ref }) => ref).filter(ref => !NOT_REFERENCES.has(ref))).toEqual(
      [...listed].sort(),
    );
  });

  it('USER_REFERENCES pairs each key to business_users with the business column of that key', async () => {
    const { rows } = await pool.query<{ ref: string; business: string }>(
      `SELECT cl.relname || '.' || u.attname AS ref, b.attname AS business
       FROM pg_constraint k
       JOIN pg_class cl ON cl.oid = k.conrelid
       JOIN LATERAL unnest(k.conkey, k.confkey) AS cu(con, ref) ON true
       JOIN pg_attribute u ON u.attrelid = k.conrelid AND u.attnum = cu.con
       JOIN pg_attribute ru ON ru.attrelid = k.confrelid AND ru.attnum = cu.ref
       JOIN LATERAL unnest(k.conkey, k.confkey) AS cb(con, ref) ON true
       JOIN pg_attribute b ON b.attrelid = k.conrelid AND b.attnum = cb.con
       JOIN pg_attribute rb ON rb.attrelid = k.confrelid AND rb.attnum = cb.ref
       WHERE k.contype = 'f' AND k.confrelid = 'accounter_schema.business_users'::regclass
         AND ru.attname = 'user_id' AND rb.attname = 'business_id'`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const { ref, business } of rows) {
      const entry = USER_REFERENCES.find(({ table, column }) => `${table}.${column}` === ref);
      expect({ ref, business: entry?.business }).toEqual({ ref, business });
    }
  });
});
