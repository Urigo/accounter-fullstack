import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { PoalimSecurityPriceInput } from '../../../../__generated__/types.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { PoalimSecurityPricesProvider } from '../poalim-security-prices.provider.js';

let pool: Pool;
let provider: PoalimSecurityPricesProvider;

// The price tables carry a real owner_id FK, so the tenant this suite acts as must exist in
// accounter_schema.businesses. Its own id, so the Poalim ingestion suite running alongside never
// sees these rows. Seeded in beforeAll, removed in afterAll.
const TEST_OWNER_ID = '00000000-0000-0000-0000-0000000005ed';

// Synthetic values only: made-up keys, round prices.
const KEY_A = '99000001';
const KEY_B = '99000002';
const KEY_C = '99000003';

function createMockAuthContextProvider(): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: TEST_OWNER_ID },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'scraper',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  const authContextProvider = createMockAuthContextProvider();
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  provider = new PoalimSecurityPricesProvider(dbClient, authContextProvider);

  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name)
     VALUES ($1, 'poalim-security-prices-test-owner')
     ON CONFLICT (id) DO NOTHING`,
    [TEST_OWNER_ID],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id)
     VALUES ($1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [TEST_OWNER_ID],
  );
});

afterAll(async () => {
  // The price, security and execution rows cascade with the tenant.
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [TEST_OWNER_ID]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [
    TEST_OWNER_ID,
  ]);
  // Do NOT close db here: the shared pool is managed by the vitest global setup teardown.
});

async function clearOwned() {
  for (const table of [
    'poalim_security_prices',
    'poalim_securities',
    'poalim_securities_transactions',
  ]) {
    await pool.query(`DELETE FROM accounter_schema.${table} WHERE owner_id = $1`, [TEST_OWNER_ID]);
  }
}

beforeEach(clearOwned);

const price = (overrides: Partial<PoalimSecurityPriceInput> = {}): PoalimSecurityPriceInput => ({
  securityKey: KEY_A,
  date: '2026-01-05',
  closePrice: 100,
  currencyCode: 'USD',
  currencyDivider: 1,
  source: 'HISTORY',
  ...overrides,
});

async function storedPrices(securityKey = KEY_A) {
  const { rows } = await pool.query<{
    price_date: string;
    close_price: string;
    currency_code: string | null;
    currency_divider: string | null;
    source: string;
    owner_id: string;
  }>(
    `SELECT to_char(price_date, 'YYYY-MM-DD') AS price_date, close_price::text AS close_price,
            currency_code, currency_divider::text AS currency_divider, source, owner_id
     FROM accounter_schema.poalim_security_prices
     WHERE owner_id = $1 AND security_key = $2
     ORDER BY price_date`,
    [TEST_OWNER_ID, securityKey],
  );
  return rows;
}

describe('uploadPoalimSecurityPrices', () => {
  it('inserts new prices and stamps the owner from the auth context', async () => {
    const result = await provider.uploadPoalimSecurityPrices([
      price(),
      price({ date: '2026-01-06', closePrice: 101.25, currencyCode: 'gbp', currencyDivider: 100 }),
    ]);
    expect(result).toEqual({
      inserted: 2,
      updated: 0,
      unchanged: 0,
      removed: 0,
      rewrittenSecurityKeys: [],
    });

    const rows = await storedPrices();
    expect(rows).toEqual([
      {
        price_date: '2026-01-05',
        close_price: '100',
        currency_code: 'USD',
        currency_divider: '1',
        source: 'HISTORY',
        owner_id: TEST_OWNER_ID,
      },
      {
        price_date: '2026-01-06',
        close_price: '101.25',
        currency_code: 'GBP',
        currency_divider: '100',
        source: 'HISTORY',
        owner_id: TEST_OWNER_ID,
      },
    ]);
  });

  it('is idempotent: uploading the same prices again changes nothing', async () => {
    await provider.uploadPoalimSecurityPrices([price(), price({ date: '2026-01-06' })]);
    const result = await provider.uploadPoalimSecurityPrices([
      price(),
      price({ date: '2026-01-06' }),
    ]);
    expect(result).toEqual({
      inserted: 0,
      updated: 0,
      unchanged: 2,
      removed: 0,
      rewrittenSecurityKeys: [],
    });
  });

  it('lets a history close overwrite a last known price for the same date', async () => {
    await provider.uploadPoalimSecurityPrices([price({ source: 'LAST_KNOWN', closePrice: 95 })]);
    const result = await provider.uploadPoalimSecurityPrices([price()]);

    expect(result).toMatchObject({ updated: 1, rewrittenSecurityKeys: [] });
    expect(await storedPrices()).toMatchObject([{ close_price: '100', source: 'HISTORY' }]);
  });

  it('never lets a last known price overwrite a history close', async () => {
    await provider.uploadPoalimSecurityPrices([price()]);
    const result = await provider.uploadPoalimSecurityPrices([
      price({ source: 'LAST_KNOWN', closePrice: 95 }),
    ]);

    expect(result).toMatchObject({ inserted: 0, updated: 0, unchanged: 1 });
    expect(await storedPrices()).toMatchObject([{ close_price: '100', source: 'HISTORY' }]);
  });

  it('keeps a last known price up to date', async () => {
    await provider.uploadPoalimSecurityPrices([price({ source: 'LAST_KNOWN', closePrice: 95 })]);
    const result = await provider.uploadPoalimSecurityPrices([
      price({ source: 'LAST_KNOWN', closePrice: 96 }),
    ]);

    expect(result).toMatchObject({ updated: 1 });
    expect(await storedPrices()).toMatchObject([{ close_price: '96', source: 'LAST_KNOWN' }]);
  });

  it('reports a rewritten history and applies the new close', async () => {
    await provider.uploadPoalimSecurityPrices([
      price(),
      price({ securityKey: KEY_B, closePrice: 20 }),
    ]);
    const result = await provider.uploadPoalimSecurityPrices([
      price({ closePrice: 50 }),
      price({ securityKey: KEY_B, closePrice: 20 }),
      price({ date: '2026-01-06', closePrice: 51 }),
    ]);

    expect(result).toEqual({
      inserted: 1,
      updated: 1,
      unchanged: 1,
      removed: 0,
      rewrittenSecurityKeys: [KEY_A],
    });
    expect(await storedPrices()).toMatchObject([
      { price_date: '2026-01-05', close_price: '50' },
      { price_date: '2026-01-06', close_price: '51' },
    ]);
  });

  describe('replace mode', () => {
    it('deletes the stored history of the key first, and keeps its last known prices', async () => {
      await provider.uploadPoalimSecurityPrices([
        price({ date: '2026-01-02', closePrice: 200 }),
        price({ date: '2026-01-05', closePrice: 200 }),
        price({ date: '2026-02-27', closePrice: 300, source: 'LAST_KNOWN' }),
        price({ securityKey: KEY_B, closePrice: 20 }),
      ]);

      const result = await provider.uploadPoalimSecurityPrices(
        [price({ date: '2026-01-05', closePrice: 100 }), price({ date: '2026-01-06' })],
        [KEY_A],
      );

      expect(result).toEqual({
        inserted: 1,
        updated: 1,
        unchanged: 0,
        removed: 1,
        rewrittenSecurityKeys: [],
      });
      expect(await storedPrices()).toMatchObject([
        { price_date: '2026-01-05', close_price: '100', source: 'HISTORY' },
        { price_date: '2026-01-06', close_price: '100', source: 'HISTORY' },
        { price_date: '2026-02-27', close_price: '300', source: 'LAST_KNOWN' },
      ]);
      // Other keys are untouched.
      expect(await storedPrices(KEY_B)).toMatchObject([{ close_price: '20' }]);
    });

    it('counts a re-uploaded series as unchanged and stores it again', async () => {
      await provider.uploadPoalimSecurityPrices([price(), price({ date: '2026-01-06' })]);
      const result = await provider.uploadPoalimSecurityPrices(
        [price(), price({ date: '2026-01-06' })],
        [KEY_A],
      );

      expect(result).toMatchObject({ inserted: 0, updated: 0, unchanged: 2, removed: 0 });
      expect(await storedPrices()).toHaveLength(2);
    });

    it('can delete a history with no prices to upload', async () => {
      await provider.uploadPoalimSecurityPrices([price(), price({ date: '2026-01-06' })]);
      const result = await provider.uploadPoalimSecurityPrices([], [KEY_A]);

      expect(result).toMatchObject({ removed: 2 });
      expect(await storedPrices()).toEqual([]);
    });
  });

  it('rolls back the whole upload when a write fails', async () => {
    await provider.uploadPoalimSecurityPrices([price(), price({ date: '2026-01-06' })]);
    await expect(
      provider.uploadPoalimSecurityPrices(
        // Passes the server's checks, refused by the database: a day February does not have.
        [price({ date: '2026-01-07' }), price({ date: '2026-02-30' as never })],
        [KEY_A],
      ),
    ).rejects.toThrow();
    expect(await storedPrices()).toHaveLength(2);
  });

  it('refuses invalid prices before writing anything', async () => {
    await expect(
      provider.uploadPoalimSecurityPrices([price(), price({ securityKey: KEY_B, closePrice: 0 })]),
    ).rejects.toThrow(/positive/);
    expect(await storedPrices()).toEqual([]);
  });

  it('returns an empty result for an empty upload', async () => {
    expect(await provider.uploadPoalimSecurityPrices([])).toEqual({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      removed: 0,
      rewrittenSecurityKeys: [],
    });
  });

  it('upserts uploads larger than one chunk', async () => {
    const start = Date.UTC(2020, 0, 1);
    const prices = Array.from({ length: 1500 }, (_, i) =>
      price({
        date: new Date(start + i * 86_400_000).toISOString().slice(0, 10) as never,
        closePrice: 100 + i,
      }),
    );
    expect(await provider.uploadPoalimSecurityPrices(prices)).toMatchObject({ inserted: 1500 });
    expect(await provider.uploadPoalimSecurityPrices(prices)).toMatchObject({ unchanged: 1500 });
  });
});

// ── Targets ─────────────────────────────────────────────────────────────────────

async function insertExecution(security: string, tradeDate: string, tradeType: string) {
  await pool.query(
    `INSERT INTO accounter_schema.poalim_securities_transactions
       (owner_id, bank_number, branch_number, account_number, security, trade_date, trade_type,
        transaction_type)
     VALUES ($1, 12, 615, 100000, $2, $3, $4, $4)`,
    [TEST_OWNER_ID, security, tradeDate, tradeType],
  );
}

async function insertListedSecurity(securityKey: string, asOfDate: string) {
  await pool.query(
    `INSERT INTO accounter_schema.poalim_securities
       (owner_id, bank_number, branch_number, account_number, as_of_date, security_key, eng_name,
        heb_name, item_type, is_foreign, currency_code, exchange, equity_type, equity_sub_type)
     VALUES ($1, 12, 615, 100000, $2, $3, 'DEMO ETF', 'DEMO ETF', 'Equity', true, 'USD', 'DEMO', 1, 1)`,
    [TEST_OWNER_ID, asOfDate, securityKey],
  );
}

const BUY = 'קניה';
const SELL = 'מכירה';

describe('getPoalimSecurityPriceTargets', () => {
  it('returns nothing for an owner with no securities', async () => {
    expect(await provider.getPoalimSecurityPriceTargets()).toEqual([]);
  });

  it('returns every key the owner traded or holds, each once', async () => {
    await insertExecution(KEY_A, '2024-03-10', BUY);
    await insertExecution(KEY_A, '2024-05-10', SELL);
    await insertExecution(KEY_B, '2023-06-01', BUY);
    await insertListedSecurity(KEY_A, '2025-01-01T10:00:00+02:00');
    await insertListedSecurity(KEY_C, '2025-02-01T10:00:00+02:00');

    expect(await provider.getPoalimSecurityPriceTargets()).toEqual([
      // A fully sold key is still a target.
      { securityKey: KEY_A, fetchFrom: '2024-03-10' },
      { securityKey: KEY_B, fetchFrom: '2023-06-01' },
      // Only listed: held from before the executions, so from the start of the owner history.
      { securityKey: KEY_C, fetchFrom: '2023-06-01' },
    ]);
  });

  it('starts a key first seen being sold at the start of the owner history', async () => {
    await insertExecution(KEY_A, '2024-03-10', SELL);
    await insertExecution(KEY_B, '2023-06-01', BUY);

    expect(await provider.getPoalimSecurityPriceTargets()).toEqual([
      { securityKey: KEY_A, fetchFrom: '2023-06-01' },
      { securityKey: KEY_B, fetchFrom: '2023-06-01' },
    ]);
  });

  it('reads a first day that buys and sells as a holding from before that day', async () => {
    await insertExecution(KEY_A, '2024-03-10', BUY);
    await insertExecution(KEY_A, '2024-03-10', SELL);
    await insertExecution(KEY_B, '2023-06-01', BUY);

    expect(await provider.getPoalimSecurityPriceTargets()).toEqual([
      { securityKey: KEY_A, fetchFrom: '2023-06-01' },
      { securityKey: KEY_B, fetchFrom: '2023-06-01' },
    ]);
  });

  it('falls back to the first listing date, in Israel time, when the owner has no executions', async () => {
    // 23:30 UTC on the last day of January is already 1 February in Israel.
    await insertListedSecurity(KEY_C, '2025-01-31T23:30:00Z');
    await insertListedSecurity(KEY_C.replace(/3$/, '4'), '2025-03-01T10:00:00+02:00');

    expect(await provider.getPoalimSecurityPriceTargets()).toEqual([
      { securityKey: KEY_C, fetchFrom: '2025-02-01' },
      { securityKey: '99000004', fetchFrom: '2025-03-01' },
    ]);
  });

  it('starts a week before the newest stored history close, ignoring last known prices', async () => {
    await insertExecution(KEY_A, '2024-03-10', BUY);
    await insertExecution(KEY_B, '2024-03-10', BUY);
    await provider.uploadPoalimSecurityPrices([
      price({ date: '2026-03-02' }),
      price({ date: '2026-03-03' }),
      price({ date: '2026-03-20', source: 'LAST_KNOWN' }),
      price({ securityKey: KEY_B, date: '2026-03-20', source: 'LAST_KNOWN' }),
    ]);

    expect(await provider.getPoalimSecurityPriceTargets()).toEqual([
      { securityKey: KEY_A, fetchFrom: '2026-02-24' },
      { securityKey: KEY_B, fetchFrom: '2024-03-10' },
    ]);
  });
});
