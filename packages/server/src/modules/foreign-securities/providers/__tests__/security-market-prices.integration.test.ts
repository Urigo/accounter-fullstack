import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { marketValueOf } from '../../helpers/security-market-price.helper.js';
import type { SecurityBusinessRow, SecurityExecutionRow } from '../../types.js';
import type { ForeignSecuritiesProvider } from '../foreign-securities.provider.js';
import type { SecurityBusinessesProvider } from '../security-businesses.provider.js';
import { SecurityMarketPricesProvider } from '../security-market-prices.provider.js';

let pool: Pool;

// The price table carries a real owner_id FK, so the tenants this suite reads as must exist in
// accounter_schema.businesses. Ids of its own, so no other suite sees these rows.
const TEST_OWNER_ID = '00000000-0000-0000-0000-0000000007a1';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-0000000007a2';
const SECURITY_BUSINESS_ID = '00000000-0000-0000-0000-0000000007a3';

// Synthetic values only: made-up keys, round prices.
const KEY_A = '99000001';
const KEY_B = '99000002';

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
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

/** What the provider reads of a security's reference row and executions, per test */
let isForeignByKey: Map<string, boolean>;
let ownerExecutions: SecurityExecutionRow[];

/**
 * The security business's identifiers, reference rows and executions are stubbed: those
 * providers have suites of their own, and this one is about the price reads.
 */
const DEFAULT_IDENTIFIERS = [
  { identifier_type: 'POALIM_SECURITY_KEY', identifier_value: KEY_A, owner_id: TEST_OWNER_ID },
  { identifier_type: 'POALIM_SECURITY_KEY', identifier_value: KEY_B, owner_id: TEST_OWNER_ID },
  { identifier_type: 'ISIN', identifier_value: 'XX0000000001', owner_id: TEST_OWNER_ID },
];

function createProvider(identifiers = DEFAULT_IDENTIFIERS) {
  const dbClient = new TenantAwareDBClient(new DBProvider(pool), createMockAuthContextProvider());
  const securityBusinessesProvider = {
    getIdentifiersByBusinessIdLoader: {
      load: () => Promise.resolve(identifiers),
    },
  } as unknown as SecurityBusinessesProvider;
  const foreignSecuritiesProvider = {
    securityByKeyLoader: {
      load: ({ securityKey }: { securityKey: string }) =>
        Promise.resolve(
          isForeignByKey.has(securityKey) ? { is_foreign: isForeignByKey.get(securityKey) } : null,
        ),
    },
    executionsBySecurityBusinessIdLoader: { load: () => Promise.resolve(ownerExecutions) },
  } as unknown as ForeignSecuritiesProvider;
  return new SecurityMarketPricesProvider(
    dbClient,
    securityBusinessesProvider,
    foreignSecuritiesProvider,
  );
}

const SECURITY_BUSINESS = {
  id: SECURITY_BUSINESS_ID,
  owner_id: TEST_OWNER_ID,
} as SecurityBusinessRow;

async function seedOwner(id: string, name: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name)
     VALUES ($1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [id, name],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id)
     VALUES ($1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [id],
  );
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seedOwner(TEST_OWNER_ID, 'security-market-prices-test-owner');
  await seedOwner(OTHER_OWNER_ID, 'security-market-prices-test-other-owner');
});

afterAll(async () => {
  // The price rows cascade with the tenant.
  for (const id of [TEST_OWNER_ID, OTHER_OWNER_ID]) {
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
  }
  // Do NOT close db here: the shared pool is managed by the vitest global setup teardown.
});

beforeEach(async () => {
  await pool.query(
    'DELETE FROM accounter_schema.poalim_security_prices WHERE owner_id = ANY($1::uuid[])',
    [[TEST_OWNER_ID, OTHER_OWNER_ID]],
  );
  await pool.query(
    'DELETE FROM accounter_schema.poalim_security_price_restatements WHERE owner_id = ANY($1::uuid[])',
    [[TEST_OWNER_ID, OTHER_OWNER_ID]],
  );
  isForeignByKey = new Map();
  ownerExecutions = [];
});

async function storePrice(row: {
  ownerId?: string;
  securityKey?: string;
  date: TimelessDateString;
  closePrice: number;
  source?: 'HISTORY' | 'LAST_KNOWN';
  currencyCode?: string | null;
  currencyDivider?: number | null;
  fetchedAt?: string;
  basisRestatementId?: string;
}) {
  await pool.query(
    `INSERT INTO accounter_schema.poalim_security_prices
       (owner_id, security_key, price_date, close_price, currency_code, currency_divider, source,
        fetched_at, basis_restatement_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      row.ownerId ?? TEST_OWNER_ID,
      row.securityKey ?? KEY_A,
      row.date,
      row.closePrice,
      row.currencyCode === undefined ? 'USD' : row.currencyCode,
      row.currencyDivider === undefined ? 1 : row.currencyDivider,
      row.source ?? 'HISTORY',
      row.fetchedAt ?? '2026-11-01T00:00:00Z',
      row.basisRestatementId ?? null,
    ],
  );
}

/** A detected rewrite of the history of KEY_A; returns its id */
async function storeRestatement(row: {
  firstDetectedAt: string;
  lastChangedDate: TimelessDateString;
  impliedRatio: number | null;
  appliedAt?: string;
  ownerId?: string;
}): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO accounter_schema.poalim_security_price_restatements
       (owner_id, security_key, first_detected_at, last_detected_at, first_changed_date,
        last_changed_date, changed_count, changes, implied_ratio, applied_at)
     VALUES ($1, $2, $3, $3, $4, $4, 1, '[]'::jsonb, $5, $6)
     RETURNING id`,
    [
      row.ownerId ?? TEST_OWNER_ID,
      KEY_A,
      row.firstDetectedAt,
      row.lastChangedDate,
      row.impliedRatio,
      row.appliedAt ?? null,
    ],
  );
  return rows[0].id;
}

describe('latestPriceLoader', () => {
  it('finds the last price on or before each date, and none before the first', async () => {
    await storePrice({ date: '2026-11-02', closePrice: 100 });
    await storePrice({ date: '2026-11-04', closePrice: 104 });
    const provider = createProvider();

    const [before, onFirst, between, after] = await Promise.all(
      (['2026-11-01', '2026-11-02', '2026-11-03', '2026-12-31'] as TimelessDateString[]).map(date =>
        provider.latestPriceLoader.load({ ownerId: TEST_OWNER_ID, securityKey: KEY_A, date }),
      ),
    );

    expect(before).toBeNull();
    expect(onFirst).toMatchObject({ date: '2026-11-02', closePrice: 100 });
    expect(between).toMatchObject({ date: '2026-11-02', closePrice: 100 });
    expect(after).toMatchObject({
      date: '2026-11-04',
      closePrice: 104,
      securityKey: KEY_A,
      ownerId: TEST_OWNER_ID,
      source: 'HISTORY',
      currencyCode: 'USD',
      currencyDivider: 1,
    });
    expect(after?.fetchedAt).toEqual(new Date('2026-11-01T00:00:00Z'));
  });

  it("reads only the owner's own prices", async () => {
    await storePrice({ date: '2026-11-02', closePrice: 100 });
    await storePrice({ ownerId: OTHER_OWNER_ID, date: '2026-11-05', closePrice: 999 });
    const provider = createProvider();

    const price = await provider.latestPriceLoader.load({
      ownerId: TEST_OWNER_ID,
      securityKey: KEY_A,
      date: '2026-11-30',
    });

    expect(price).toMatchObject({ date: '2026-11-02', closePrice: 100 });
  });

  it('reads a null divider as 1', async () => {
    await storePrice({ date: '2026-11-02', closePrice: 100, currencyDivider: null });
    const provider = createProvider();

    const price = await provider.latestPriceLoader.load({
      ownerId: TEST_OWNER_ID,
      securityKey: KEY_A,
      date: '2026-11-02',
    });

    expect(price?.currencyDivider).toBe(1);
  });
});

describe('priceHistoryLoader', () => {
  it('returns the prices in the range, both ends included, oldest first', async () => {
    for (const [date, closePrice] of [
      ['2026-11-01', 99],
      ['2026-11-02', 100],
      ['2026-11-03', 101],
      ['2026-11-04', 102],
    ] as const) {
      await storePrice({ date, closePrice });
    }
    const provider = createProvider();

    const [history, empty] = await Promise.all([
      provider.priceHistoryLoader.load({
        ownerId: TEST_OWNER_ID,
        securityKey: KEY_A,
        from: '2026-11-02',
        to: '2026-11-03',
      }),
      provider.priceHistoryLoader.load({
        ownerId: TEST_OWNER_ID,
        securityKey: KEY_B,
        from: '2026-11-02',
        to: '2026-11-03',
      }),
    ]);

    expect(history.map(price => [price.date, price.closePrice])).toEqual([
      ['2026-11-02', 100],
      ['2026-11-03', 101],
    ]);
    expect(empty).toEqual([]);
  });
});

describe('getMarketPrice', () => {
  it('takes the newest price of any of the security keys', async () => {
    await storePrice({ securityKey: KEY_A, date: '2026-11-02', closePrice: 100 });
    await storePrice({
      securityKey: KEY_B,
      date: '2026-11-03',
      closePrice: 12_000,
      source: 'LAST_KNOWN',
      currencyCode: 'ILS',
      currencyDivider: 100,
    });
    const provider = createProvider();

    expect(await provider.getMarketPrice(SECURITY_BUSINESS, '2026-11-02')).toMatchObject({
      securityKey: KEY_A,
      closePrice: 100,
      splitFactor: 1,
    });
    expect(await provider.getMarketPrice(SECURITY_BUSINESS, '2026-11-30')).toMatchObject({
      securityKey: KEY_B,
      source: 'LAST_KNOWN',
      currencyDivider: 100,
    });
    expect(await provider.getMarketPrice(SECURITY_BUSINESS, '2026-10-01')).toBeNull();
  });

  it("undoes a foreign security's split once a scrape since its booking confirms it", async () => {
    await storePrice({ date: '2026-06-01', closePrice: 50, fetchedAt: '2026-06-20T00:00:00Z' });
    await storePrice({ date: '2026-06-15', closePrice: 52, fetchedAt: '2026-06-20T00:00:00Z' });
    isForeignByKey.set(KEY_A, true);
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    expect(await provider.getMarketPrice(SECURITY_BUSINESS, '2026-06-05')).toMatchObject({
      closePrice: 50,
      splitFactor: 2,
      splitAdjustmentConfirmed: true,
    });
    expect(await provider.getMarketPrice(SECURITY_BUSINESS, '2026-06-30')).toMatchObject({
      closePrice: 52,
      splitFactor: 1,
      splitAdjustmentConfirmed: true,
    });
  });

  it('leaves the split unconfirmed while no history price was written since its booking', async () => {
    await storePrice({ date: '2026-06-01', closePrice: 50, fetchedAt: '2026-06-08T00:00:00Z' });
    // a last known price written later does not confirm anything
    await storePrice({
      date: '2026-06-02',
      closePrice: 51,
      source: 'LAST_KNOWN',
      fetchedAt: '2026-06-20T00:00:00Z',
    });
    isForeignByKey.set(KEY_A, true);
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    expect(await provider.latestHistoryWriteLoader.load({ ownerId: TEST_OWNER_ID, securityKey: KEY_A }))
      .toEqual(new Date('2026-06-08T00:00:00Z'));
    const history = await provider.getMarketPriceHistory(
      SECURITY_BUSINESS,
      '2026-06-01',
      '2026-06-30',
    );
    expect(
      history.map(price => [price.date, price.splitFactor, price.splitAdjustmentConfirmed]),
    ).toEqual([
      ['2026-06-01', 1, false],
      // a last known price is real, but in the 14 days before the booking, with no restatement to
      // say when the split took effect, it may already be the price after it
      ['2026-06-02', 1, false],
    ]);
  });

  it('multiplies the prices written under the matching restatement, not the ones kept', async () => {
    const rewrite = await storeRestatement({
      firstDetectedAt: '2026-06-12T00:00:00Z',
      lastChangedDate: '2026-06-04',
      impliedRatio: 0.5,
      appliedAt: '2026-06-13T00:00:00Z',
    });
    await storePrice({
      date: '2026-05-01',
      closePrice: 50,
      fetchedAt: '2026-06-13T00:00:00Z',
      basisRestatementId: rewrite,
    });
    // kept from before the rewrite: the real price
    await storePrice({ date: '2026-05-04', closePrice: 101, fetchedAt: '2026-05-05T00:00:00Z' });
    isForeignByKey.set(KEY_A, true);
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    const history = await provider.getMarketPriceHistory(
      SECURITY_BUSINESS,
      '2026-05-01',
      '2026-05-31',
    );
    expect(
      history.map(price => [
        price.date,
        price.basisRestatementId,
        price.splitFactor,
        price.splitAdjustmentConfirmed,
      ]),
    ).toEqual([
      ['2026-05-01', rewrite, 2, true],
      ['2026-05-04', null, 1, true],
    ]);
  });

  it('treats a close an apply kept after its history like the applied ones', async () => {
    // The bank restated on 2026-06-05 and the account booked the split on 2026-06-10.
    const rewrite = await storeRestatement({
      firstDetectedAt: '2026-06-05T00:00:00Z',
      lastChangedDate: '2026-06-04',
      impliedRatio: 0.5,
      appliedAt: '2026-06-09T00:00:00Z',
    });
    // the applied history ends on 2026-06-06
    for (const [date, closePrice] of [
      ['2026-06-01', 50],
      ['2026-06-06', 51],
    ] as const) {
      await storePrice({
        date,
        closePrice,
        fetchedAt: '2026-06-09T00:00:00Z',
        basisRestatementId: rewrite,
      });
    }
    // an upload stored this close while the history was being fetched, and the apply kept it
    await storePrice({
      date: '2026-06-08',
      closePrice: 52,
      fetchedAt: '2026-06-08T12:00:00Z',
      basisRestatementId: rewrite,
    });
    isForeignByKey.set(KEY_A, true);
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    const history = await provider.getMarketPriceHistory(
      SECURITY_BUSINESS,
      '2026-06-01',
      '2026-06-30',
    );
    expect(
      history.map(price => [price.date, price.splitFactor, price.splitAdjustmentConfirmed]),
    ).toEqual([
      ['2026-06-01', 2, true],
      ['2026-06-06', 2, true],
      ['2026-06-08', 2, true],
    ]);
    // valued after the booking, the kept close is the real price of the 20 post-split units
    const after = await provider.getMarketValue(SECURITY_BUSINESS, ownerExecutions, '2026-06-30');
    expect(after.price).toMatchObject({ date: '2026-06-08', closePrice: 52 });
    expect(marketValueOf(after.shares, after.price)?.amount).toBe(20 * 52);
  });

  it('a rewrite after the booking settles only the rows written under it', async () => {
    const late = await storeRestatement({
      firstDetectedAt: '2026-06-20T00:00:00Z',
      lastChangedDate: '2026-06-12',
      impliedRatio: 0.5,
    });
    await storePrice({
      date: '2026-05-01',
      closePrice: 50,
      fetchedAt: '2026-06-20T00:00:00Z',
      basisRestatementId: late,
    });
    await storePrice({ date: '2026-05-04', closePrice: 101, fetchedAt: '2026-05-05T00:00:00Z' });
    isForeignByKey.set(KEY_A, true);
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    const history = await provider.getMarketPriceHistory(
      SECURITY_BUSINESS,
      '2026-05-01',
      '2026-05-31',
    );
    expect(
      history.map(price => [price.date, price.splitFactor, price.splitAdjustmentConfirmed]),
    ).toEqual([
      ['2026-05-01', 2, true],
      ['2026-05-04', 1, false],
    ]);
  });

  it('multiplies a Tel Aviv close from the day it dropped by the ratio to the booking', async () => {
    // halved on 2026-06-02; the bank books the 2-for-1 split on 2026-06-10
    for (const [date, closePrice] of [
      ['2026-05-28', 101],
      ['2026-06-01', 100],
      ['2026-06-02', 50],
      ['2026-06-08', 52],
    ] as const) {
      await storePrice({ date, closePrice, currencyCode: 'ILS' });
    }
    isForeignByKey.set(KEY_A, false);
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    const history = await provider.getMarketPriceHistory(
      SECURITY_BUSINESS,
      '2026-05-28',
      '2026-06-30',
    );
    expect(
      history.map(price => [price.date, price.splitFactor, price.splitAdjustmentConfirmed]),
    ).toEqual([
      ['2026-05-28', 1, true],
      ['2026-06-01', 1, true],
      ['2026-06-02', 2, true],
      ['2026-06-08', 2, true],
    ]);
    // valued after the booking: the real close of the 20 units after the split
    const after = await provider.getMarketValue(SECURITY_BUSINESS, ownerExecutions, '2026-06-30');
    expect(marketValueOf(after.shares, after.price)?.amount).toBe(20 * 52);
    expect(after.shares.every(share => share.confirmed)).toBe(true);
  });

  it('leaves a Tel Aviv close before the booking unconfirmed when no close dropped by the ratio', async () => {
    await storePrice({ date: '2026-06-01', closePrice: 50 });
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    isForeignByKey.set(KEY_A, false);

    expect(await createProvider().getMarketPrice(SECURITY_BUSINESS, '2026-06-05')).toMatchObject({
      splitFactor: 1,
      splitAdjustmentConfirmed: false,
    });
  });

  it('leaves a security with no reference row unadjusted, and unconfirmed across a split', async () => {
    await storePrice({ date: '2026-06-01', closePrice: 50 });
    await storePrice({ date: '2026-06-12', closePrice: 26 });
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    expect(await provider.getMarketPrice(SECURITY_BUSINESS, '2026-06-05')).toMatchObject({
      splitFactor: 1,
      splitAdjustmentConfirmed: false,
    });
    // a value taken at a price from before the booking is not settled either
    for (const date of ['2026-06-05', '2026-06-11'] as const) {
      const { shares } = await provider.getMarketValue(SECURITY_BUSINESS, ownerExecutions, date);
      expect(shares.map(share => [share.splitFactor, share.confirmed])).toEqual([[1, false]]);
    }
    // a price from the booking on is after the split
    const after = await provider.getMarketValue(SECURITY_BUSINESS, ownerExecutions, '2026-06-30');
    expect(marketValueOf(after.shares, after.price)?.amount).toBe(20 * 26);
    expect(after.shares.every(share => share.confirmed)).toBe(true);
  });

  it('leaves a security with no reference row and no split confirmed', async () => {
    await storePrice({ date: '2026-06-01', closePrice: 50 });
    ownerExecutions = [buy('2026-01-05', 10)];

    expect(await createProvider().getMarketPrice(SECURITY_BUSINESS, '2026-06-05')).toMatchObject({
      splitFactor: 1,
      splitAdjustmentConfirmed: true,
    });
  });
});

describe('getMarketPriceHistory', () => {
  it('merges the keys by date, each price with its own split factor', async () => {
    // the default fetchedAt is after the split's booking, so it is confirmed
    await storePrice({ securityKey: KEY_A, date: '2026-06-01', closePrice: 50 });
    await storePrice({ securityKey: KEY_B, date: '2026-06-01', closePrice: 5000 });
    await storePrice({ securityKey: KEY_A, date: '2026-06-15', closePrice: 52 });
    isForeignByKey.set(KEY_A, true);
    isForeignByKey.set(KEY_B, false);
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    const history = await provider.getMarketPriceHistory(
      SECURITY_BUSINESS,
      '2026-06-01',
      '2026-06-30',
    );

    expect(history.map(price => [price.date, price.securityKey, price.splitFactor])).toEqual([
      ['2026-06-01', KEY_A, 2],
      ['2026-06-01', KEY_B, 1],
      ['2026-06-15', KEY_A, 1],
    ]);
  });
});

describe('getMarketPriceGap', () => {
  it('finds the earliest price of any key after the date, not on it', async () => {
    await storePrice({ securityKey: KEY_A, date: '2026-03-01', closePrice: 100 });
    await storePrice({ securityKey: KEY_A, date: '2026-04-01', closePrice: 101 });
    await storePrice({
      securityKey: KEY_B,
      date: '2026-03-20',
      closePrice: 9000,
      source: 'LAST_KNOWN',
    });
    const provider = createProvider();

    expect(await provider.getMarketPriceGap(SECURITY_BUSINESS, '2026-03-01')).toEqual({
      hasPoalimKey: true,
      firstPriceAfter: { date: '2026-03-20', source: 'LAST_KNOWN' },
    });
    expect(await provider.getMarketPriceGap(SECURITY_BUSINESS, '2026-02-28')).toEqual({
      hasPoalimKey: true,
      firstPriceAfter: { date: '2026-03-01', source: 'HISTORY' },
    });
    expect(await provider.getMarketPriceGap(SECURITY_BUSINESS, '2026-04-01')).toEqual({
      hasPoalimKey: true,
      firstPriceAfter: null,
    });
  });

  it("reads only the owner's own prices", async () => {
    await storePrice({ ownerId: OTHER_OWNER_ID, date: '2026-03-01', closePrice: 100 });
    const provider = createProvider();

    expect(await provider.getMarketPriceGap(SECURITY_BUSINESS, '2026-01-01')).toEqual({
      hasPoalimKey: true,
      firstPriceAfter: null,
    });
  });

  it('says so when the security has no Poalim key', async () => {
    await storePrice({ date: '2026-03-01', closePrice: 100 });
    const provider = createProvider(DEFAULT_IDENTIFIERS.filter(row => row.identifier_type === 'ISIN'));

    expect(await provider.getMarketPriceGap(SECURITY_BUSINESS, '2026-01-01')).toEqual({
      hasPoalimKey: false,
      firstPriceAfter: null,
    });
  });
});

describe('restatementsLoader', () => {
  it("reads each key's restatements, the owner's own, in detection order", async () => {
    const second = await storeRestatement({
      firstDetectedAt: '2026-09-12T00:00:00Z',
      lastChangedDate: '2026-09-04',
      impliedRatio: null,
    });
    const first = await storeRestatement({
      firstDetectedAt: '2026-03-12T00:00:00Z',
      lastChangedDate: '2026-03-04',
      impliedRatio: 0.5,
      appliedAt: '2026-03-13T00:00:00Z',
    });
    await storeRestatement({
      ownerId: OTHER_OWNER_ID,
      firstDetectedAt: '2026-01-12T00:00:00Z',
      lastChangedDate: '2026-01-04',
      impliedRatio: 0.5,
    });
    const provider = createProvider();

    const [restatements, none] = await Promise.all([
      provider.restatementsLoader.load({ ownerId: TEST_OWNER_ID, securityKey: KEY_A }),
      provider.restatementsLoader.load({ ownerId: TEST_OWNER_ID, securityKey: KEY_B }),
    ]);

    expect(restatements).toEqual([
      {
        id: first,
        securityKey: KEY_A,
        firstDetectedAt: new Date('2026-03-12T00:00:00Z'),
        lastChangedDate: '2026-03-04',
        impliedRatio: 0.5,
        appliedAt: new Date('2026-03-13T00:00:00Z'),
      },
      {
        id: second,
        securityKey: KEY_A,
        firstDetectedAt: new Date('2026-09-12T00:00:00Z'),
        lastChangedDate: '2026-09-04',
        impliedRatio: null,
        appliedAt: null,
      },
    ]);
    expect(none).toEqual([]);
  });
});

describe('getMarketValue', () => {
  it('values each account with the split counted from its own booking', async () => {
    // a 2-for-1 split: account A books it on 10/06, account B only on 12/06
    await storePrice({ date: '2026-06-01', closePrice: 50, fetchedAt: '2026-06-20T00:00:00Z' });
    await storePrice({ date: '2026-06-11', closePrice: 52, fetchedAt: '2026-06-20T00:00:00Z' });
    isForeignByKey.set(KEY_A, true);
    ownerExecutions = [
      buy('2026-01-05', 10, ACCOUNT_A),
      buy('2026-01-05', 20, ACCOUNT_B),
      splitBooking('2026-06-10', 10, ACCOUNT_A),
      splitBooking('2026-06-12', 20, ACCOUNT_B),
    ];
    const provider = createProvider();

    // between the bookings: A holds 20 post-split units at 52, B still 20 pre-split units at 104
    const between = await provider.getMarketValue(SECURITY_BUSINESS, ownerExecutions, '2026-06-11');
    expect(between.price).toMatchObject({ date: '2026-06-11', splitFactor: 1 });
    expect(marketValueOf(between.shares, between.price)?.amount).toBe(20 * 52 + 20 * 104);

    // narrowed to account B alone
    const accountB = await provider.getMarketValue(
      SECURITY_BUSINESS,
      ownerExecutions.filter(row => row.account_number === ACCOUNT_B),
      '2026-06-11',
    );
    expect(marketValueOf(accountB.shares, accountB.price)?.amount).toBe(20 * 104);

    // before either booking, and after both, every account agrees with the security price
    const before = await provider.getMarketValue(SECURITY_BUSINESS, ownerExecutions, '2026-06-05');
    expect(marketValueOf(before.shares, before.price)?.amount).toBe(30 * 100);
    const after = await provider.getMarketValue(SECURITY_BUSINESS, ownerExecutions, '2026-06-30');
    expect(marketValueOf(after.shares, after.price)?.amount).toBe(60 * 52);
  });

  it('leaves the value unconfirmed from a trade between the split and its booking to the booking', async () => {
    // the bank's rewrite for the split confirms the ratio read off the holding before the trade
    const rewrite = await storeRestatement({
      firstDetectedAt: '2026-06-12T00:00:00Z',
      lastChangedDate: '2026-06-04',
      impliedRatio: 0.5,
    });
    await storePrice({
      date: '2026-06-01',
      closePrice: 50,
      fetchedAt: '2026-06-20T00:00:00Z',
      basisRestatementId: rewrite,
    });
    await storePrice({
      date: '2026-06-08',
      closePrice: 52,
      fetchedAt: '2026-06-20T00:00:00Z',
      basisRestatementId: rewrite,
    });
    isForeignByKey.set(KEY_A, true);
    // held 10; 2 bought after the split took effect; +10 booked: still 2 for 1
    ownerExecutions = [buy('2026-01-05', 10), buy('2026-06-05', 2), splitBooking('2026-06-10', 10)];
    const provider = createProvider();

    const valueOn = async (date: TimelessDateString) => {
      const { price, shares } = await provider.getMarketValue(
        SECURITY_BUSINESS,
        ownerExecutions,
        date,
      );
      return [marketValueOf(shares, price)?.amount, shares.every(share => share.confirmed)];
    };
    expect(await valueOn('2026-06-04')).toEqual([10 * 100, true]);
    // 12 units, mixing both bases: valued as if all from before the split, and unconfirmed
    expect(await valueOn('2026-06-08')).toEqual([12 * 104, false]);
    expect(await valueOn('2026-06-30')).toEqual([22 * 52, true]);
  });

  describe('an account holding a dual listing under both keys, booked on different days', () => {
    // 10 units under each key; the bank books the 2-for-1 split 10 days apart under the two
    const valueOn = async (date: TimelessDateString) => {
      const { price, shares } = await createProvider().getMarketValue(
        SECURITY_BUSINESS,
        ownerExecutions,
        date,
      );
      return [marketValueOf(shares, price)?.amount, shares.every(share => share.confirmed)];
    };
    const withBookings = async (keyABooking: TimelessDateString, keyBBooking: TimelessDateString) => {
      const rewrite = await storeRestatement({
        firstDetectedAt: '2026-06-22T00:00:00Z',
        lastChangedDate: '2026-06-04',
        impliedRatio: 0.5,
      });
      await storePrice({
        date: '2026-06-12',
        closePrice: 50,
        fetchedAt: '2026-06-22T00:00:00Z',
        basisRestatementId: rewrite,
      });
      isForeignByKey.set(KEY_A, true);
      ownerExecutions = [
        buy('2026-01-05', 10),
        execution({ security: KEY_B, trade_date: '2026-01-05', nv: '10' }),
        splitBooking(keyABooking, 10),
        { ...splitBooking(keyBBooking, 10), security: KEY_B },
      ];
    };

    it('key A booked first: its units mix both bases until the later booking', async () => {
      await withBookings('2026-06-10', '2026-06-20');
      // 20 units after the split and 10 before: not 30 at one price
      expect((await valueOn('2026-06-15'))[1]).toBe(false);
      expect(await valueOn('2026-06-25')).toEqual([40 * 50, true]);
    });

    it('key B booked first: the same', async () => {
      await withBookings('2026-06-20', '2026-06-10');
      expect((await valueOn('2026-06-15'))[1]).toBe(false);
      expect(await valueOn('2026-06-25')).toEqual([40 * 50, true]);
    });
  });

  it('a booking that is not a whole multiple: values before it unconfirmed, after it confirmed', async () => {
    await storePrice({ date: '2026-05-01', closePrice: 100, fetchedAt: '2026-05-02T00:00:00Z' });
    await storePrice({ date: '2026-06-15', closePrice: 70, fetchedAt: '2026-06-16T00:00:00Z' });
    isForeignByKey.set(KEY_A, true);
    // held 10; +5 booked: a 3-for-2 split, whose ratio is not read
    ownerExecutions = [buy('2026-01-05', 10), splitBooking('2026-06-10', 5)];
    const provider = createProvider();

    const valueOn = async (date: TimelessDateString) => {
      const { price, shares } = await provider.getMarketValue(
        SECURITY_BUSINESS,
        ownerExecutions,
        date,
      );
      return [marketValueOf(shares, price)?.amount, shares.every(share => share.confirmed)];
    };
    expect(await valueOn('2026-05-31')).toEqual([10 * 100, false]);
    expect(await valueOn('2026-06-30')).toEqual([15 * 70, true]);
  });

  it('loads the restatements of a key the bank does not say is foreign or Tel Aviv', async () => {
    // no split was booked, but the bank rewrote the history by more than 10%
    await storeRestatement({
      firstDetectedAt: '2026-05-02T00:00:00Z',
      lastChangedDate: '2026-04-30',
      impliedRatio: 0.5,
    });
    await storePrice({ date: '2026-04-01', closePrice: 50, fetchedAt: '2026-05-02T00:00:00Z' });
    await storePrice({ date: '2026-05-04', closePrice: 52, fetchedAt: '2026-05-05T00:00:00Z' });
    ownerExecutions = [buy('2026-01-05', 10)];
    const provider = createProvider();

    const history = await provider.getMarketPriceHistory(
      SECURITY_BUSINESS,
      '2026-04-01',
      '2026-05-31',
    );
    expect(history.map(price => [price.date, price.splitAdjustmentConfirmed])).toEqual([
      ['2026-04-01', false],
      ['2026-05-04', true],
    ]);
  });
});

let nextExecutionId = 0;

function execution(overrides: Partial<SecurityExecutionRow>): SecurityExecutionRow {
  nextExecutionId += 1;
  return {
    id: `00000000-0000-0000-0000-${String(nextExecutionId).padStart(12, '0')}`,
    owner_id: TEST_OWNER_ID,
    security: KEY_A,
    bank_number: 12,
    branch_number: 600,
    account_number: 111_111,
    trade_date: '2026-01-05',
    trade_type: 'קניה',
    transaction_type: 'קניה',
    trade_price: '100',
    nv: '10',
    trade_currency: 'דולר ארה"ב',
    settlement_currency: 'דולר ארה"ב',
    net_value_trade_currency: '-1000',
    net_value_settlement_currency: '-1000',
    net_value_nis: '-3000',
    trade_gross_value_trade_currency: '1000',
    is_cancel_transaction: 'לא',
    ...overrides,
  } as SecurityExecutionRow;
}

const ACCOUNT_A = 111_111;
const ACCOUNT_B = 222_222;

const buy = (date: TimelessDateString, units: number, accountNumber = ACCOUNT_A) =>
  execution({ trade_date: date, nv: String(units), account_number: accountNumber });

/** The bank's booking of a forward split: a corporate-event transfer in at price 0 */
const splitBooking = (date: TimelessDateString, units: number, accountNumber = ACCOUNT_A) =>
  execution({
    account_number: accountNumber,
    trade_date: date,
    trade_type: 'העברה לזכות הפקדון',
    transaction_type: 'תשלומים ואירועי חברה',
    trade_price: '0',
    nv: String(units),
    net_value_trade_currency: '0',
    net_value_settlement_currency: '0',
    net_value_nis: '0',
    trade_gross_value_trade_currency: '0',
  });
