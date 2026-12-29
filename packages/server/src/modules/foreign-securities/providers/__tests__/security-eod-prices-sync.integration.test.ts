import type { Pool, PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import {
  createDroppablePool,
  dropConnection,
  uncaughtExceptionsDuring,
} from '../../../../__tests__/helpers/lost-connection.js';
import { dropRlsRole, ensureRlsRole, runAsRlsRole } from '../../../../__tests__/helpers/rls-role.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
} from '../../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import type {
  EodhdClient,
  EodhdEodPrice,
  EodhdListing,
} from '../../../app-providers/eodhd-client.js';
import {
  heldTargetsFromRows,
  readHoldingExecutionsAcrossTenants,
  SecurityEodPricesSyncProvider,
} from '../security-eod-prices-sync.provider.js';

let pool: Pool;

// Two tenants of this suite's own, holding the same security at different times
const TENANT_A = '00000000-0000-0000-0000-0000000e0d0a';
const TENANT_B = '00000000-0000-0000-0000-0000000e0d0b';
const SECURITY_A = '00000000-0000-0000-0000-0000000e0da1';
const SECURITY_B = '00000000-0000-0000-0000-0000000e0db1';

// Synthetic ISINs (ZZ...), so no other suite and no real listing shares them
const ISIN = 'ZZEOD0000001';
const ISIN_FRESH = 'ZZEOD0000002';
const ISIN_UNLISTED = 'ZZEOD0000003';
const SYMBOL = 'ZZEOD1.US';
const SYMBOL_FRESH = 'ZZEOD2.US';

const TODAY: TimelessDateString = '2026-12-14';
const BUY = 'קניה';
const SELL = 'מכירה';

/** A stand-in for EODHD: one close per weekday, 100 + the day of the month */
function fakeEodhd() {
  const calls = {
    search: [] as string[],
    eod: [] as Array<{ symbol: string; from: TimelessDateString; to: TimelessDateString }>,
  };
  const listings: Record<string, EodhdListing[]> = {
    [ISIN]: [
      {
        symbol: SYMBOL,
        code: 'ZZEOD1',
        exchange: 'US',
        name: 'Synthetic one',
        type: 'ETF',
        currency: 'USD',
        isin: ISIN,
        isPrimary: true,
      },
    ],
    [ISIN_FRESH]: [
      {
        symbol: SYMBOL_FRESH,
        code: 'ZZEOD2',
        exchange: 'US',
        name: 'Synthetic two',
        type: 'ETF',
        currency: 'USD',
        isin: ISIN_FRESH,
        isPrimary: true,
      },
    ],
  };
  const client = {
    isConfigured: true,
    searchByIsin: async (isin: string) => {
      calls.search.push(isin);
      return listings[isin] ?? [];
    },
    getEndOfDayPrices: async (
      symbol: string,
      from: TimelessDateString,
      to: TimelessDateString,
    ): Promise<EodhdEodPrice[]> => {
      calls.eod.push({ symbol, from, to });
      const prices: EodhdEodPrice[] = [];
      for (let date = from; compareTimelessDates(date, to) <= 0; date = addDaysToTimelessDate(date, 1)) {
        const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
        if (weekday !== 0 && weekday !== 6) {
          const close = 100 + Number(date.slice(8));
          prices.push({ date, close, adjustedClose: close, volume: 1 });
        }
      }
      return prices;
    },
  };
  return { client: client as unknown as EodhdClient, calls };
}

async function seedTenant(id: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name) VALUES ($1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [id, `eod-sync-test-tenant-${id.slice(-1)}`],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1) ON CONFLICT (id) DO NOTHING`,
    [id],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES ($1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [id],
  );
  await pool.query(
    `WITH account AS (INSERT INTO accounter_schema.user_accounts DEFAULT VALUES RETURNING id)
     INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
     SELECT id, $1, 'business_owner' FROM account`,
    [id],
  );
}

async function seedSecurity(ownerId: string, id: string, isin: string, key: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, owner_id, name, type)
     VALUES ($1, $2, $3, 'business')`,
    [id, ownerId, `eod-sync-test-security-${key}`],
  );
  await pool.query(`INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $2)`, [
    id,
    ownerId,
  ]);
  await pool.query(
    `INSERT INTO accounter_schema.businesses_securities (id, owner_id, isin, symbol, currency_code)
     VALUES ($1, $2, $3, 'ZZEOD', 'USD')`,
    [id, ownerId, isin],
  );
  await pool.query(
    `INSERT INTO accounter_schema.security_identifiers
       (owner_id, business_id, identifier_type, identifier_value)
     VALUES ($1, $2, 'POALIM_SECURITY_KEY', $3)`,
    [ownerId, id, key],
  );
}

async function seedExecution(
  ownerId: string,
  key: string,
  tradeDate: TimelessDateString,
  tradeType: string,
  nv: number,
) {
  await pool.query(
    `INSERT INTO accounter_schema.poalim_securities_transactions (
       owner_id, bank_number, branch_number, account_number, security, trade_date, value_date,
       trade_type, transaction_type, nv, trade_price, net_value_trade_currency, trade_currency
     ) VALUES ($1, 12, 615, 100000, $2, $3, $3, $4, $4, $5, 100, 1000, 'דולר ארה"ב')`,
    [ownerId, key, tradeDate, tradeType, nv],
  );
}

async function clearGlobalRows() {
  await pool.query(
    `DELETE FROM accounter_schema.security_eod_prices WHERE symbol = ANY($1::text[])`,
    [[SYMBOL, SYMBOL_FRESH]],
  );
  await pool.query(
    `DELETE FROM accounter_schema.security_eod_fetched_ranges WHERE symbol = ANY($1::text[])`,
    [[SYMBOL, SYMBOL_FRESH]],
  );
  await pool.query(
    `DELETE FROM accounter_schema.security_eod_listings WHERE isin = ANY($1::text[])`,
    [[ISIN, ISIN_FRESH, ISIN_UNLISTED]],
  );
}

/** This suite's tenant rows; also run first, in case an earlier run stopped before its cleanup */
async function deleteSuiteRows() {
  // The securities first: businesses, then their entities (that FK does not cascade); their
  // identifiers and reference rows cascade from businesses. Then the tenants, the same way.
  const securities = [SECURITY_A, SECURITY_B];
  const tenants = [TENANT_A, TENANT_B];
  await pool.query(
    `DELETE FROM accounter_schema.poalim_securities_transactions WHERE owner_id = ANY($1)`,
    [tenants],
  );
  await pool.query(`DELETE FROM accounter_schema.businesses WHERE id = ANY($1)`, [securities]);
  await pool.query(`DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1)`, [
    securities,
  ]);
  await pool.query(`DELETE FROM accounter_schema.business_users WHERE business_id = ANY($1)`, [
    tenants,
  ]);
  await pool.query(`DELETE FROM accounter_schema.businesses_admin WHERE id = ANY($1)`, [tenants]);
  await pool.query(`DELETE FROM accounter_schema.businesses WHERE id = ANY($1)`, [tenants]);
  await pool.query(`DELETE FROM accounter_schema.financial_entities WHERE id = ANY($1)`, [tenants]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await ensureRlsRole(pool, {
    grants: [
      'business_users',
      'invitations',
      'poalim_securities_transactions',
      'security_identifiers',
      'businesses_securities',
    ].map(table => ({ table, privileges: 'SELECT' })),
  });

  await deleteSuiteRows();
  await seedTenant(TENANT_A);
  await seedTenant(TENANT_B);
  await seedSecurity(TENANT_A, SECURITY_A, ISIN, 'ZZEOD-A');
  await seedSecurity(TENANT_B, SECURITY_B, ISIN, 'ZZEOD-B');
  // Tenant A: held 2026-01-05 to 2026-02-10. Tenant B: from 2026-06-01 on, still held.
  await seedExecution(TENANT_A, 'ZZEOD-A', '2026-01-05', BUY, 10);
  await seedExecution(TENANT_A, 'ZZEOD-A', '2026-02-10', SELL, 10);
  await seedExecution(TENANT_B, 'ZZEOD-B', '2026-06-01', BUY, 3);
});

beforeEach(clearGlobalRows);

afterAll(async () => {
  await clearGlobalRows();
  await deleteSuiteRows();
  await dropRlsRole(pool);
});

describe('reading the holdings of every tenant', () => {
  it('sees every tenant under row level security, and joins their held days per security', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      const rows = await runAsRlsRole(client, () => readHoldingExecutionsAcrossTenants(client));
      await client.query('COMMIT');

      const ours = rows.filter(row => row.isin === ISIN);
      expect(new Set(ours.map(row => row.security_business_id))).toEqual(
        new Set([SECURITY_A, SECURITY_B]),
      );
      expect(heldTargetsFromRows(ours, '2026-12-13')).toEqual([
        {
          isin: ISIN,
          currency: 'USD',
          bankSymbol: 'ZZEOD',
          held: [
            { from: '2026-01-05', to: '2026-02-10' },
            { from: '2026-06-01', to: '2026-12-13' },
          ],
        },
      ]);
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  });

  it('sees nothing of the tenants without the widened scope', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      // No tenant session at all: the policies refuse to answer rather than answer for everyone
      await expect(
        runAsRlsRole(client, () =>
          client.query(`SELECT count(*) FROM accounter_schema.businesses_securities`),
        ),
      ).rejects.toThrow();
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  });
});

describe('SecurityEodPricesSyncProvider.ensurePrices', () => {
  const target = {
    isin: ISIN,
    currency: 'USD',
    bankSymbol: 'ZZEOD',
    held: [
      { from: '2026-01-05' as TimelessDateString, to: '2026-02-10' as TimelessDateString },
      { from: '2026-06-01' as TimelessDateString, to: '2026-12-13' as TimelessDateString },
    ],
  };

  it('fetches only the held days, once, and serves the last close on or before a date', async () => {
    const { client, calls } = fakeEodhd();
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(pool), client);

    const first = await sync.ensurePrices([target], { today: TODAY, maxRequests: 10 });
    expect(first).toMatchObject({
      securities: 1,
      listingsLookedUp: 1,
      listingsMissing: 0,
      priceRequests: 2,
      requestsWithoutCloses: 0,
      requestsShortOfHistory: 0,
      stoppedBy: null,
      failures: [],
    });
    // The held periods, a week earlier for the close before each start, up to yesterday
    expect(calls.eod).toEqual([
      { symbol: SYMBOL, from: '2025-12-29', to: '2026-02-10' },
      { symbol: SYMBOL, from: '2026-05-25', to: '2026-12-13' },
    ]);

    // Nothing between the two periods was asked or stored
    const { rows } = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM accounter_schema.security_eod_prices
       WHERE symbol = $1 AND price_date BETWEEN '2026-02-11' AND '2026-05-24'`,
      [SYMBOL],
    );
    expect(rows[0].count).toBe(0);

    // A Saturday reads Friday's close
    expect(await sync.getLatestPrices([{ symbol: SYMBOL, date: '2026-01-10' }])).toEqual([
      { symbol: SYMBOL, date: '2026-01-09', close: 109, adjustedClose: 109, currency: 'USD' },
    ]);

    // Again, right away: nothing at all. The weekend after the last close is not asked again
    // until its wait is over, however often it is asked for.
    calls.search.length = 0;
    calls.eod.length = 0;
    const second = await sync.ensurePrices([target], { today: TODAY, maxRequests: 10 });
    expect(second).toMatchObject({ listingsLookedUp: 0, priceRequests: 0 });
    expect(calls.search).toEqual([]);
    expect(calls.eod).toEqual([]);

    // Once the wait is over, those days only, once
    await pool.query(
      `UPDATE accounter_schema.security_eod_fetched_ranges
       SET retry_after = now() - interval '1 minute'
       WHERE symbol = $1 AND retry_after IS NOT NULL`,
      [SYMBOL],
    );
    const third = await sync.ensurePrices([target], { today: TODAY, maxRequests: 10 });
    expect(third).toMatchObject({ priceRequests: 1 });
    expect(calls.eod).toEqual([{ symbol: SYMBOL, from: '2026-12-12', to: '2026-12-13' }]);
    const { rows: waiting } = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM accounter_schema.security_eod_fetched_ranges
       WHERE symbol = $1 AND retry_after IS NOT NULL`,
      [SYMBOL],
    );
    // The expired record was replaced by the new one, not kept alongside it
    expect(waiting[0].count).toBe(1);
  });

  it('asks an old range that returned no closes again later, not never', async () => {
    const { client, calls } = fakeEodhd();
    const empty = {
      ...client,
      isConfigured: true,
      searchByIsin: client.searchByIsin,
      getEndOfDayPrices: async (
        symbol: string,
        from: TimelessDateString,
        to: TimelessDateString,
      ) => {
        calls.eod.push({ symbol, from, to });
        return [];
      },
    } as unknown as EodhdClient;
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(pool), empty);
    const old = { ...target, held: [target.held[0]] };

    expect(await sync.ensurePrices([old], { today: TODAY, maxRequests: 10 })).toMatchObject({
      priceRequests: 1,
      requestsWithoutCloses: 1,
    });
    const { rows } = await pool.query<{ retry_days: number }>(
      `SELECT round(extract(epoch FROM retry_after - fetched_at) / 86400)::int AS retry_days
       FROM accounter_schema.security_eod_fetched_ranges WHERE symbol = $1`,
      [SYMBOL],
    );
    expect(rows).toEqual([{ retry_days: 30 }]);

    calls.eod.length = 0;
    await sync.ensurePrices([old], { today: TODAY, maxRequests: 10 });
    expect(calls.eod).toEqual([]);
  });

  it('asks again later for history the provider did not return, as on a plan with one year of it', async () => {
    const { client, calls } = fakeEodhd();
    const HISTORY_FROM = '2026-03-02';
    const shortHistory = {
      isConfigured: true,
      searchByIsin: client.searchByIsin,
      getEndOfDayPrices: async (
        symbol: string,
        from: TimelessDateString,
        to: TimelessDateString,
      ) => {
        const prices = await client.getEndOfDayPrices(symbol, from, to);
        return prices.filter(price => compareTimelessDates(price.date, HISTORY_FROM) >= 0);
      },
    } as unknown as EodhdClient;
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(pool), shortHistory);
    const held = { ...target, held: [{ from: '2026-01-05', to: '2026-12-13' }] } as typeof target;

    expect(await sync.ensurePrices([held], { today: TODAY, maxRequests: 10 })).toMatchObject({
      priceRequests: 1,
      requestsShortOfHistory: 1,
    });
    const { rows } = await pool.query<{ from_date: string; to_date: string; final: boolean }>(
      `SELECT to_char(from_date, 'YYYY-MM-DD') AS from_date, to_char(to_date, 'YYYY-MM-DD') AS to_date,
              retry_after IS NULL AS final
       FROM accounter_schema.security_eod_fetched_ranges WHERE symbol = $1 ORDER BY from_date`,
      [SYMBOL],
    );
    // The days before the first close are not final: a plan with more history fills them in
    expect(rows).toEqual([
      { from_date: '2025-12-29', to_date: '2026-03-01', final: false },
      { from_date: '2026-03-02', to_date: '2026-12-11', final: true },
      { from_date: '2026-12-12', to_date: '2026-12-13', final: false },
    ]);

    // Until their wait is over, they are not asked again
    calls.eod.length = 0;
    expect(await sync.ensurePrices([held], { today: TODAY, maxRequests: 10 })).toMatchObject({
      priceRequests: 0,
    });
    expect(calls.eod).toEqual([]);
  });

  it('stops at the request budget and says what is left', async () => {
    const { client, calls } = fakeEodhd();
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(pool), client);
    const result = await sync.ensurePrices([{ ...target, isin: ISIN_FRESH }], {
      today: TODAY,
      maxRequests: 2,
    });
    expect(result).toMatchObject({
      listingsLookedUp: 1,
      priceRequests: 1,
      pendingRequests: 1,
      stoppedBy: 'BUDGET',
    });
    expect(calls.eod).toHaveLength(1);
  });

  it('remembers a security the provider has no listing of', async () => {
    const { client, calls } = fakeEodhd();
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(pool), client);
    const unlisted = { ...target, isin: ISIN_UNLISTED };

    expect(await sync.ensurePrices([unlisted], { today: TODAY, maxRequests: 10 })).toMatchObject({
      listingsLookedUp: 1,
      listingsMissing: 1,
      priceRequests: 0,
    });
    calls.search.length = 0;
    expect(await sync.ensurePrices([unlisted], { today: TODAY, maxRequests: 10 })).toMatchObject({
      listingsLookedUp: 0,
      listingsMissing: 1,
    });
    expect(calls.search).toEqual([]);
  });

  it('does nothing without a token', async () => {
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(pool), {
      isConfigured: false,
    } as unknown as EodhdClient);
    expect(await sync.sync({ maxRequests: 10 })).toMatchObject({ skipped: true, priceRequests: 0 });
  });
});

describe('SecurityEodPricesSyncProvider when Postgres drops its connection', () => {
  const target = {
    isin: ISIN,
    currency: 'USD',
    bankSymbol: 'ZZEOD',
    held: [{ from: '2026-01-05' as TimelessDateString, to: '2026-02-10' as TimelessDateString }],
  };
  let droppable: Pool;

  afterEach(async () => {
    await droppable.end();
  });

  it('finishes a run that lost the connection of its lock, and leaves no lock behind', async () => {
    droppable = createDroppablePool();
    // The lock is the first thing a run takes a connection for
    let lockConnection: PoolClient | undefined;
    droppable.once('connect', client => {
      lockConnection = client;
    });
    const { client, calls } = fakeEodhd();
    const searchByIsin = client.searchByIsin.bind(client);
    client.searchByIsin = async isin => {
      await dropConnection(lockConnection!);
      return searchByIsin(isin);
    };
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(droppable), client);
    // The database is shared with other suites, so not every tenant's holdings
    vi.spyOn(sync, 'getHeldTargets').mockResolvedValue([target]);
    const now = new Date(`${TODAY}T10:00:00Z`);

    const uncaught = await uncaughtExceptionsDuring(async () => {
      expect(await sync.sync({ now, maxRequests: 10 })).toMatchObject({
        priceRequests: 1,
        failures: [],
        skipped: false,
      });
    });
    expect(uncaught).toEqual([]);
    expect(calls.eod).toHaveLength(1);

    expect(await sync.sync({ now, maxRequests: 10 })).toMatchObject({
      priceRequests: 0,
      skipped: false,
    });
  });

  it('fails the reading of the holdings, not the process', async () => {
    droppable = createDroppablePool({ before: 'COMMIT' });
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(droppable), fakeEodhd().client);

    const uncaught = await uncaughtExceptionsDuring(() =>
      expect(sync.getHeldTargets('2026-12-13')).rejects.toThrow(/connection/),
    );
    expect(uncaught).toEqual([]);

    // The next one gets a connection that works
    const targets = await sync.getHeldTargets('2026-12-13');
    expect(targets.map(({ isin }) => isin)).toContain(ISIN);
  });

  it('fails the storing of one range of closes, not the process', async () => {
    droppable = createDroppablePool({ before: 'COMMIT' });
    const sync = new SecurityEodPricesSyncProvider(new DBProvider(droppable), fakeEodhd().client);

    const uncaught = await uncaughtExceptionsDuring(async () => {
      expect(await sync.ensurePrices([target], { today: TODAY, maxRequests: 10 })).toMatchObject({
        pricesStored: 0,
        failures: [{ symbol: SYMBOL, message: expect.stringMatching(/connection/) }],
      });
    });
    expect(uncaught).toEqual([]);

    // Nothing of it was recorded as fetched, so the next run asks for it again
    expect(await sync.ensurePrices([target], { today: TODAY, maxRequests: 10 })).toMatchObject({
      priceRequests: 1,
      failures: [],
    });
  });
});
