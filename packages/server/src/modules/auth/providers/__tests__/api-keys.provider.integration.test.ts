import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as jose from 'jose';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { ensureUserAccount } from '../../../../__tests__/helpers/seed-helpers.js';
import type { Environment } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { ApiKeysProvider } from '../api-keys.provider.js';
import { AuthContextProvider } from '../auth-context.provider.js';

vi.mock('jose', async importOriginal => ({
  // Keep the real error classes: the provider tells them apart with `instanceof`.
  errors: (await importOriginal<typeof import('jose')>()).errors,
  createRemoteJWKSet: vi.fn(),
  jwtVerify: vi.fn(),
}));

let pool: Pool;

const BUSINESS_A = '00000000-0000-0000-0000-0000000a9c10';
const BUSINESS_B = '00000000-0000-0000-0000-0000000a9c11';
const OWNER_USER_ID = '00000000-0000-4000-8000-0000000a9c20';
const OWNER_AUTH0_ID = 'auth0|api-keys-integration-owner';

const env = { auth0: { domain: 'test.auth0.com', audience: 'aud' } } as unknown as Environment;

function createProvider(auth0UserId: string, scopeBusinessIds?: string[]) {
  vi.mocked(jose.createRemoteJWKSet).mockReturnValue({} as never);
  vi.mocked(jose.jwtVerify).mockResolvedValue({
    payload: { sub: auth0UserId, exp: 1, email: null, email_verified: false, permissions: [] },
  } as never);

  const dbProvider = new DBProvider(pool);
  const authContextProvider = new AuthContextProvider(
    env,
    {
      authType: 'jwt',
      token: 'valid-token',
      ...(scopeBusinessIds
        ? { requestedBusinessScope: { kind: 'valid', businessIds: scopeBusinessIds } }
        : {}),
    } as never,
    dbProvider,
  );
  const db = new TenantAwareDBClient(dbProvider, authContextProvider);
  return new ApiKeysProvider(db, authContextProvider, new AuditLogsProvider(db));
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

async function seedMembership(
  userId: string,
  auth0UserId: string,
  businessId: string,
  updatedAt: string,
) {
  await ensureUserAccount(pool, userId, auth0UserId);
  await pool.query(
    `INSERT INTO accounter_schema.business_users (user_id, business_id, role_id, updated_at)
     VALUES ($1, $2, 'business_owner', $3)
     ON CONFLICT DO NOTHING`,
    [userId, businessId, updatedAt],
  );
}

async function cleanup() {
  await pool.query('DELETE FROM accounter_schema.audit_logs WHERE business_id = ANY($1)', [
    [BUSINESS_A, BUSINESS_B],
  ]);
  await pool.query('DELETE FROM accounter_schema.api_keys WHERE business_id = ANY($1)', [
    [BUSINESS_A, BUSINESS_B],
  ]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seedBusiness(BUSINESS_A, 'api-keys-integration-a');
  await seedBusiness(BUSINESS_B, 'api-keys-integration-b');
  // Business A is the most recently updated row, so it is the owner's primary membership.
  await seedMembership(OWNER_USER_ID, OWNER_AUTH0_ID, BUSINESS_A, '2030-01-01T00:00:00Z');
  await seedMembership(OWNER_USER_ID, OWNER_AUTH0_ID, BUSINESS_B, '2029-01-01T00:00:00Z');
});

beforeEach(cleanup);

afterAll(async () => {
  await cleanup();
  await pool.query('DELETE FROM accounter_schema.business_users WHERE business_id = ANY($1)', [
    [BUSINESS_A, BUSINESS_B],
  ]);
  for (const id of [BUSINESS_A, BUSINESS_B]) {
    await pool.query('DELETE FROM accounter_schema.businesses_admin WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
  }
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

async function auditActions(businessId: string) {
  const { rows } = await pool.query<{ action: string; user_id: string | null }>(
    `SELECT action, user_id FROM accounter_schema.audit_logs
     WHERE business_id = $1 AND entity = 'ApiKey'
     ORDER BY created_at`,
    [businessId],
  );
  return rows;
}

/** The business a request with this key acts in. */
async function businessOf(apiKey: string) {
  const context = await new AuthContextProvider(
    env,
    { authType: 'apiKey', token: apiKey },
    new DBProvider(pool),
  ).getAuthContext();
  return context?.tenant.businessId ?? null;
}

describe('ApiKeysProvider (real database)', () => {
  it('stores the hashed key and audits its creation', async () => {
    const { apiKey, record } = await createProvider(OWNER_AUTH0_ID).generateApiKey(
      'nightly scraper',
      'scraper',
      30,
    );

    const { rows } = await pool.query(
      `SELECT key_hash, key_hint, business_id, expires_at - created_at = INTERVAL '30 days' AS in_time
       FROM accounter_schema.api_keys WHERE id = $1`,
      [record.id],
    );
    expect(rows).toEqual([
      {
        key_hash: createHash('sha256').update(apiKey).digest('hex'),
        key_hint: apiKey.slice(-4),
        business_id: BUSINESS_A,
        in_time: true,
      },
    ]);
    await expect(auditActions(BUSINESS_A)).resolves.toEqual([
      { action: 'API_KEY_CREATED', user_id: OWNER_USER_ID },
    ]);
  });

  it('lists and revokes a key, auditing the revocation', async () => {
    const { record } = await createProvider(OWNER_AUTH0_ID).generateApiKey(
      'to revoke',
      'scraper',
      null,
    );

    await expect(createProvider(OWNER_AUTH0_ID).listApiKeys()).resolves.toEqual([
      expect.objectContaining({ id: record.id, name: 'to revoke' }),
    ]);
    await expect(createProvider(OWNER_AUTH0_ID).revokeApiKey(record.id)).resolves.toBe(true);
    await expect(createProvider(OWNER_AUTH0_ID).listApiKeys()).resolves.toEqual([]);
    await expect(auditActions(BUSINESS_A)).resolves.toEqual([
      { action: 'API_KEY_CREATED', user_id: OWNER_USER_ID },
      { action: 'API_KEY_REVOKED', user_id: OWNER_USER_ID },
    ]);
  });

  it('gives keys that work until they expire or are revoked', async () => {
    const provider = createProvider(OWNER_AUTH0_ID);
    const [expiring, revoked, old] = await Promise.all(
      ['expiring', 'revoked', 'old'].map(name => provider.generateApiKey(name, 'scraper', 30)),
    );
    expect(await businessOf(expiring.apiKey)).toBe(BUSINESS_A);
    expect(await businessOf(revoked.apiKey)).toBe(BUSINESS_A);

    await provider.revokeApiKey(revoked.record.id);
    await pool.query(
      `UPDATE accounter_schema.api_keys SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`,
      [expiring.record.id],
    );
    // A key from before keys had to expire.
    await pool.query('UPDATE accounter_schema.api_keys SET expires_at = NULL WHERE id = $1', [
      old.record.id,
    ]);

    expect(await businessOf(expiring.apiKey)).toBeNull();
    expect(await businessOf(revoked.apiKey)).toBeNull();
    expect(await businessOf(old.apiKey)).toBe(BUSINESS_A);
  });

  it('generates a key for a scoped business other than the primary one', async () => {
    const { record } = await createProvider(OWNER_AUTH0_ID, [BUSINESS_B]).generateApiKey(
      'scoped key',
      'scraper',
      null,
    );

    const { rows } = await pool.query<{ business_id: string }>(
      'SELECT business_id FROM accounter_schema.api_keys WHERE id = $1',
      [record.id],
    );
    expect(rows).toEqual([{ business_id: BUSINESS_B }]);
    // Audited as the user's membership in the business the key was created for.
    await expect(auditActions(BUSINESS_B)).resolves.toEqual([
      { action: 'API_KEY_CREATED', user_id: OWNER_USER_ID },
    ]);
  });
});
