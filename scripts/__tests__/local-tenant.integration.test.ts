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
import { legacyOwnerUserId, writeTenant, type LocalTenantInput } from '../local-tenant-db.js';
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
  { table: 'user_context', privileges: 'INSERT, SELECT' },
  { table: 'businesses_admin', privileges: 'INSERT, UPDATE, SELECT' },
  { table: 'business_users', privileges: 'INSERT, SELECT, DELETE' },
  { table: 'api_keys', privileges: 'INSERT, UPDATE, SELECT' },
  { table: 'audit_logs', privileges: 'INSERT, UPDATE, SELECT' },
  // What --rotate-owner moves to the new owner id.
  { table: 'invitations', privileges: 'UPDATE, SELECT' },
  { table: 'user_permission_overrides', privileges: 'UPDATE, SELECT' },
  { table: 'dynamic_report_comments', privileges: 'UPDATE, SELECT' },
  { table: 'dynamic_report_template_snapshots', privileges: 'UPDATE, SELECT' },
  { table: 'dynamic_report_threads', privileges: 'UPDATE, SELECT' },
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

  describe('--rotate-owner', () => {
    it('gives the owner a new random id, moves what the old one held, and retires it', () =>
      withTestTransaction(pool, async client => {
        const args = input();
        const first = await writeTenant(client, args);
        const oldId = first.ownerUserId;
        // Something that cascades with the membership, and something the old id wrote.
        const { rows: permissions } = await client.query<{ id: string }>(
          `SELECT id FROM accounter_schema.permissions ORDER BY id LIMIT 1`,
        );
        await client.query(
          `INSERT INTO accounter_schema.user_permission_overrides
             (user_id, business_id, permission_id, grant_type)
           VALUES ($1, $2, $3, 'grant')`,
          [oldId, first.businessId, permissions[0].id],
        );

        const rotated = await writeTenant(client, { ...args, rotateOwner: true });

        expect(rotated.created).toBe(false);
        expect(rotated.businessId).toBe(first.businessId);
        expect(rotated.replacedOwnerUserId).toBe(oldId);
        expect(rotated.ownerUserId).toMatch(RANDOM_UUID);
        expect(rotated.ownerUserId).not.toBe(oldId);
        expect(await ownersOf(client, first.businessId)).toEqual([
          { user_id: rotated.ownerUserId, auth0_user_id: null },
        ]);
        // The key is untouched.
        expect(rotated.apiKey).toMatchObject({ id: first.apiKey.id, plaintext: null });

        expect(await authenticateDevUser(client, oldId)).toBeNull();
        expect((await authenticateDevUser(client, rotated.ownerUserId))?.tenant).toMatchObject({
          businessId: first.businessId,
          roleId: 'business_owner',
        });

        const moved = await client.query<{ audit: number; overrides: number; stale: number }>(
          `SELECT
             (SELECT count(*)::int FROM accounter_schema.audit_logs
               WHERE business_id = $1 AND user_id = $2) AS audit,
             (SELECT count(*)::int FROM accounter_schema.user_permission_overrides
               WHERE business_id = $1 AND user_id = $2) AS overrides,
             (SELECT count(*)::int FROM accounter_schema.audit_logs
               WHERE business_id = $1 AND user_id = $3) AS stale`,
          [first.businessId, rotated.ownerUserId, oldId],
        );
        expect(moved.rows[0]).toEqual({ audit: 1, overrides: 1, stale: 0 });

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
});
