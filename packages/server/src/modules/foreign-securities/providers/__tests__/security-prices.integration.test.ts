import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { SecurityPricesProvider } from '../security-prices.provider.js';

let pool: Pool;

// Ids of its own: suites share one database, and this one deletes these businesses at the end.
const TEST_OWNER_ID = '00000000-0000-0000-0000-0000000007d0';
const SECURITY_ID = '00000000-0000-0000-0000-0000000007d1';
const OTHER_SECURITY_ID = '00000000-0000-0000-0000-0000000007d2';
const YEAR_END = '2024-12-31' as TimelessDateString;
const NEXT_YEAR_END = '2025-12-31' as TimelessDateString;

function createProvider(ownerId = TEST_OWNER_ID) {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: ownerId },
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
  const adminContextProvider = {
    getVerifiedAdminContext: () => Promise.resolve({ ownerId }),
  } as unknown as AdminContextProvider;
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new SecurityPricesProvider(dbClient, adminContextProvider);
}

/** A business row: self-owned for the tenant, owned by it for a security */
async function seedBusiness(id: string, ownerId: string | null, name: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', $3)
     ON CONFLICT (id) DO NOTHING`,
    [id, name, ownerId],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country)
     VALUES ($1, $2, 'ISR')
     ON CONFLICT (id) DO NOTHING`,
    [id, ownerId ?? id],
  );
}

async function seedSecurity(id: string, isin: string) {
  await seedBusiness(id, TEST_OWNER_ID, `security-prices-test-${isin}`);
  await pool.query(
    `INSERT INTO accounter_schema.businesses_securities (id, owner_id, isin, currency_code)
     VALUES ($1, $2, $3, 'USD')
     ON CONFLICT (id) DO NOTHING`,
    [id, TEST_OWNER_ID, isin],
  );
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seedBusiness(TEST_OWNER_ID, null, 'security-prices-test-owner');
  await seedSecurity(SECURITY_ID, 'US0000007A10');
  await seedSecurity(OTHER_SECURITY_ID, 'US0000007A20');
});

beforeEach(async () => {
  await pool.query('DELETE FROM accounter_schema.security_prices WHERE owner_id = $1', [
    TEST_OWNER_ID,
  ]);
});

afterAll(async () => {
  // security_prices and businesses_securities cascade with the businesses
  for (const id of [SECURITY_ID, OTHER_SECURITY_ID, TEST_OWNER_ID]) {
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
  }
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('SecurityPricesProvider', () => {
  it('sets a price, and replaces it when set again for the same date', async () => {
    const provider = createProvider();

    const first = await provider.upsertPrice({
      securityBusinessId: SECURITY_ID,
      date: YEAR_END,
      price: 101.5,
      currency: Currency.Usd,
    });
    const second = await provider.upsertPrice({
      securityBusinessId: SECURITY_ID,
      date: YEAR_END,
      price: 99.25,
      currency: Currency.Usd,
    });

    expect(second!.id).toBe(first!.id);
    expect(Number(second!.price)).toBe(99.25);
    expect(second!.owner_id).toBe(TEST_OWNER_ID);

    const prices = await createProvider().getPricesByBusinessIdLoader.load(SECURITY_ID);
    expect(prices).toHaveLength(1);
    expect(Number(prices[0]!.price)).toBe(99.25);
  });

  it('lists a security prices newest first, and the owner prices of one date by security', async () => {
    const provider = createProvider();
    await provider.upsertPrice({
      securityBusinessId: SECURITY_ID,
      date: YEAR_END,
      price: 100,
      currency: Currency.Usd,
    });
    await provider.upsertPrice({
      securityBusinessId: SECURITY_ID,
      date: NEXT_YEAR_END,
      price: 120,
      currency: Currency.Usd,
    });
    await provider.upsertPrice({
      securityBusinessId: OTHER_SECURITY_ID,
      date: YEAR_END,
      price: 7,
      currency: Currency.Usd,
    });

    const reader = createProvider();
    const prices = await reader.getPricesByBusinessIdLoader.load(SECURITY_ID);
    expect(prices.map(price => Number(price.price))).toEqual([120, 100]);

    const byDate = await reader.getPricesByOwnerAndDate(TEST_OWNER_ID, YEAR_END);
    expect([...byDate.keys()].sort()).toEqual([SECURITY_ID, OTHER_SECURITY_ID].sort());
    expect(Number(byDate.get(OTHER_SECURITY_ID)!.price)).toBe(7);
  });

  it('removes a price, and reports when there was none', async () => {
    const provider = createProvider();
    await provider.upsertPrice({
      securityBusinessId: SECURITY_ID,
      date: YEAR_END,
      price: 100,
      currency: Currency.Usd,
    });

    expect(await provider.deletePrice(SECURITY_ID, YEAR_END)).toBe(true);
    expect(await provider.deletePrice(SECURITY_ID, YEAR_END)).toBe(false);
    expect(await createProvider().getPricesByBusinessIdLoader.load(SECURITY_ID)).toEqual([]);
  });

  it('rejects a negative price', async () => {
    await expect(
      createProvider().upsertPrice({
        securityBusinessId: SECURITY_ID,
        date: YEAR_END,
        price: -1,
        currency: Currency.Usd,
      }),
    ).rejects.toThrow();
  });

  it('sets and removes several prices of a date at once', async () => {
    const provider = createProvider();
    await provider.upsertPrice({
      securityBusinessId: OTHER_SECURITY_ID,
      date: YEAR_END,
      price: 50,
      currency: Currency.Usd,
    });

    await provider.setPrices(YEAR_END, [
      { securityBusinessId: SECURITY_ID, price: 120.5, currency: Currency.Usd },
      { securityBusinessId: OTHER_SECURITY_ID, price: null, currency: Currency.Usd },
    ]);

    const prices = await createProvider().getPricesByOwnerAndDate(TEST_OWNER_ID, YEAR_END);
    expect([...prices.keys()]).toEqual([SECURITY_ID]);
    expect(Number(prices.get(SECURITY_ID)!.price)).toBe(120.5);
  });

  it('writes none of the prices when one of them fails', async () => {
    const provider = createProvider();

    await expect(
      provider.setPrices(YEAR_END, [
        { securityBusinessId: SECURITY_ID, price: 120, currency: Currency.Usd },
        { securityBusinessId: OTHER_SECURITY_ID, price: -1, currency: Currency.Usd },
      ]),
    ).rejects.toThrow();

    const prices = await createProvider().getPricesByOwnerAndDate(TEST_OWNER_ID, YEAR_END);
    expect(prices.size).toBe(0);
  });
});
