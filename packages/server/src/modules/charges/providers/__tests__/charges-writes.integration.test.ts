import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { ChargesAuthorizationProvider } from '../charges-authorization.provider.js';
import { ChargesProvider } from '../charges.provider.js';

/**
 * The charge writes and by-id reads, which run on the Prisma Client through an adapter over
 * `TenantAwareDBClient`. These pin what the client must not change from the SQL it replaced: the
 * database stamps the timestamps, an update with nothing to change still touches `updated_at`, a
 * null parameter keeps the stored value, a caller's connection is honoured, and a database error
 * reaches the caller as `pg` raised it.
 */

let pool: Pool;
const OWNER = randomUUID();

function createProvider(): ChargesProvider {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  const auth = {
    canWriteCharge: async () => {},
    canDeleteChargesByIds: async () => {},
  } as unknown as ChargesAuthorizationProvider;
  return new ChargesProvider(db, auth);
}

async function dbNow(): Promise<Date> {
  const { rows } = await pool.query<{ now: Date }>('SELECT now()::timestamp AS now');
  return rows[0]!.now;
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'charges-writes owner', 'business', NULL)`,
    [OWNER],
  );
  await pool.query(`INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)`, [
    OWNER,
  ]);
});

afterAll(async () => {
  await pool.query('DELETE FROM accounter_schema.charges WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
});

describe('ChargesProvider writes', () => {
  it('generateCharge fills the defaults and leaves the timestamps to the database', async () => {
    const provider = createProvider();
    const before = await dbNow();
    const charge = await provider.generateCharge({ ownerId: OWNER });
    const after = await dbNow();

    expect(charge).toMatchObject({
      owner_id: OWNER,
      type: null,
      user_description: null,
      tax_category_id: null,
      is_property: false,
      optional_vat: false,
      documents_optional_flag: false,
      accountant_status: 'UNAPPROVED',
      invoice_payment_currency_diff: null,
    });
    expect(charge.created_at.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(charge.created_at.getTime()).toBeLessThanOrEqual(after.getTime());
    expect(await provider.getChargeByIdLoader.load(charge.id)).toEqual(charge);
  });

  it('updateCharge keeps a field whose parameter is null or missing', async () => {
    const provider = createProvider();
    const charge = await provider.generateCharge({
      ownerId: OWNER,
      userDescription: 'kept',
      type: 'COMMON',
      optionalVAT: true,
    });

    const updated = await provider.updateCharge({
      chargeId: charge.id,
      userDescription: null,
      type: 'INTERNAL',
    });

    expect(updated).toMatchObject({
      id: charge.id,
      user_description: 'kept',
      type: 'INTERNAL',
      optional_vat: true,
    });
  });

  it('updateCharge with nothing to change still touches updated_at', async () => {
    const provider = createProvider();
    const charge = await provider.generateCharge({ ownerId: OWNER });
    await new Promise(resolve => setTimeout(resolve, 10));

    const updated = await provider.updateCharge({ chargeId: charge.id });

    expect(updated!.updated_at.getTime()).toBeGreaterThan(charge.updated_at.getTime());
    expect({ ...updated, updated_at: null }).toEqual({ ...charge, updated_at: null });
  });

  it('updateCharge returns nothing for a charge that does not exist', async () => {
    expect(await createProvider().updateCharge({ chargeId: randomUUID() })).toBeUndefined();
    expect(await createProvider().updateCharge({ chargeId: null })).toBeUndefined();
  });

  it('batchUpdateCharges skips null ids and returns the updated rows', async () => {
    const provider = createProvider();
    const first = await provider.generateCharge({ ownerId: OWNER });
    const second = await provider.generateCharge({ ownerId: OWNER });

    const updated = await provider.batchUpdateCharges({
      chargeIds: [first.id, null, second.id],
      accountantStatus: 'PENDING',
    });

    expect(updated.map(charge => charge.id).sort()).toEqual([first.id, second.id].sort());
    expect(new Set(updated.map(charge => charge.accountant_status))).toEqual(new Set(['PENDING']));
  });

  it('generateCharge runs on the connection the caller passes', async () => {
    const provider = createProvider();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const charge = await provider.generateCharge(
        { ownerId: OWNER, userDescription: 'inside' },
        client,
      );
      const inside = await client.query('SELECT 1 FROM accounter_schema.charges WHERE id = $1', [
        charge.id,
      ]);
      expect(inside.rowCount).toBe(1);
      await client.query('ROLLBACK');

      const outside = await pool.query('SELECT 1 FROM accounter_schema.charges WHERE id = $1', [
        charge.id,
      ]);
      expect(outside.rowCount).toBe(0);
    } finally {
      client.release();
    }
  });

  it('passes database errors through as pg raised them', async () => {
    const error = await createProvider()
      .updateCharge({ chargeId: 'not-a-uuid' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).constructor.name).toBe('DatabaseError');
    expect((error as { code?: string }).code).toBe('22P02');
  });

  it('deleteChargesByIds deletes the listed charges', async () => {
    const provider = createProvider();
    const charge = await provider.generateCharge({ ownerId: OWNER });

    expect(await provider.deleteChargesByIds({ chargeIds: [charge.id, null] })).toEqual([]);

    const left = await pool.query('SELECT 1 FROM accounter_schema.charges WHERE id = $1', [
      charge.id,
    ]);
    expect(left.rowCount).toBe(0);
  });
});
