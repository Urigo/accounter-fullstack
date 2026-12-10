import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
    'poalim_security_price_restatements',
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

const EMPTY_UPLOAD = { inserted: 0, updated: 0, unchanged: 0, pendingRestatements: [] };

async function restatementRecords(ownerId = TEST_OWNER_ID) {
  const { rows } = await pool.query<{
    id: string;
    security_key: string;
    first_detected_at: Date;
    last_detected_at: Date;
    first_changed_date: string;
    last_changed_date: string;
    changed_count: number;
    implied_ratio: string | null;
    changes: unknown;
    applied_at: Date | null;
  }>(
    `SELECT id, security_key, first_detected_at, last_detected_at,
            to_char(first_changed_date, 'YYYY-MM-DD') AS first_changed_date,
            to_char(last_changed_date, 'YYYY-MM-DD') AS last_changed_date,
            changed_count, implied_ratio::text AS implied_ratio, changes, applied_at
     FROM accounter_schema.poalim_security_price_restatements
     WHERE owner_id = $1
     ORDER BY first_detected_at, id`,
    [ownerId],
  );
  return rows;
}

/** The fetched_at and basis of each stored price of a key, by date. */
async function stamps(securityKey = KEY_A) {
  const { rows } = await pool.query<{
    price_date: string;
    fetched_at: Date;
    basis_restatement_id: string | null;
  }>(
    `SELECT to_char(price_date, 'YYYY-MM-DD') AS price_date, fetched_at, basis_restatement_id
     FROM accounter_schema.poalim_security_prices
     WHERE owner_id = $1 AND security_key = $2
     ORDER BY price_date`,
    [TEST_OWNER_ID, securityKey],
  );
  return Object.fromEntries(rows.map(row => [row.price_date, row]));
}

/** Three stored closes of a key: the history a rewrite is detected against. */
const SERIES_DATES = ['2026-01-05', '2026-01-06', '2026-01-07'] as const;
const series = (closePrice: number, securityKey = KEY_A) =>
  SERIES_DATES.map(date => price({ securityKey, date, closePrice }));
const NEXT_DATE = '2026-01-08';

/**
 * Stores the series at 100, then uploads it halved with a new date at 51: the bank rewrote the
 * history by 0.5. Returns the restatement of the key that upload recorded.
 */
async function firstRewrite(securityKey = KEY_A) {
  await provider.uploadPoalimSecurityPrices(series(100, securityKey));
  const result = await provider.uploadPoalimSecurityPrices([
    ...series(50, securityKey),
    price({ securityKey, date: NEXT_DATE, closePrice: 51 }),
  ]);
  const restatement = result.pendingRestatements
    .filter(pending => pending.securityKey === securityKey)
    .at(-1)!;
  return { result, restatement };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Waits until a session is queued for this owner's price lock, or fails after the timeout. */
async function waitForOwnerLockWaiter(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    // A bigint advisory key is split in two: objid holds its low 32 bits.
    const { rowCount } = await pool.query(
      `SELECT 1
       FROM pg_locks
       WHERE locktype = 'advisory'
         AND NOT granted
         AND objid::bigint = (hashtext($1)::bigint & 4294967295)`,
      [`poalim_security_prices:${TEST_OWNER_ID}`],
    );
    if (rowCount) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error('No session queued for the owner price lock in time');
    }
    await sleep(10);
  }
}

describe('uploadPoalimSecurityPrices', () => {
  it('inserts new prices and stamps the owner from the auth context', async () => {
    const result = await provider.uploadPoalimSecurityPrices([
      price(),
      price({ date: '2026-01-06', closePrice: 101.25, currencyCode: 'gbp', currencyDivider: 100 }),
    ]);
    expect(result).toEqual({ ...EMPTY_UPLOAD, inserted: 2 });

    expect(await storedPrices()).toEqual([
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
    expect((await stamps())['2026-01-05'].basis_restatement_id).toBeNull();
  });

  it('counts an identical re-upload as unchanged, and re-stamps fetched_at', async () => {
    await provider.uploadPoalimSecurityPrices([price(), price({ date: '2026-01-06' })]);
    const before = await stamps();
    await sleep(5);

    const result = await provider.uploadPoalimSecurityPrices([
      price(),
      price({ date: '2026-01-06' }),
    ]);
    expect(result).toEqual({ ...EMPTY_UPLOAD, unchanged: 2 });
    const after = await stamps();
    expect(after['2026-01-05'].fetched_at.getTime()).toBeGreaterThan(
      before['2026-01-05'].fetched_at.getTime(),
    );
  });

  it('lets a history close overwrite a last known price, without a restatement', async () => {
    await provider.uploadPoalimSecurityPrices([price({ source: 'LAST_KNOWN', closePrice: 95 })]);
    const result = await provider.uploadPoalimSecurityPrices([price()]);

    expect(result).toEqual({ ...EMPTY_UPLOAD, updated: 1 });
    expect(await storedPrices()).toMatchObject([{ close_price: '100', source: 'HISTORY' }]);
  });

  it('never lets a last known price overwrite a history close, nor re-stamp it', async () => {
    await provider.uploadPoalimSecurityPrices([price()]);
    const before = await stamps();
    const result = await provider.uploadPoalimSecurityPrices([
      price({ source: 'LAST_KNOWN', closePrice: 95 }),
    ]);

    expect(result).toEqual({ ...EMPTY_UPLOAD, unchanged: 1 });
    expect(await storedPrices()).toMatchObject([{ close_price: '100', source: 'HISTORY' }]);
    expect(await stamps()).toEqual(before);
  });

  it('replaces a last known price that moved, without a restatement', async () => {
    await provider.uploadPoalimSecurityPrices([price({ source: 'LAST_KNOWN', closePrice: 95 })]);
    const result = await provider.uploadPoalimSecurityPrices([
      price({ source: 'LAST_KNOWN', closePrice: 96 }),
    ]);

    expect(result).toEqual({ ...EMPTY_UPLOAD, updated: 1 });
    expect(await storedPrices()).toMatchObject([{ close_price: '96', source: 'LAST_KNOWN' }]);
    expect(await restatementRecords()).toEqual([]);
  });

  it('refuses invalid prices before writing anything', async () => {
    await expect(
      provider.uploadPoalimSecurityPrices([price(), price({ securityKey: KEY_B, closePrice: 0 })]),
    ).rejects.toThrow(/positive/);
    expect(await storedPrices()).toEqual([]);
  });

  it('returns an empty result for an empty upload', async () => {
    expect(await provider.uploadPoalimSecurityPrices([])).toEqual(EMPTY_UPLOAD);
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

  it('rolls back the whole upload when a later chunk fails', async () => {
    await provider.uploadPoalimSecurityPrices([price({ date: '2020-01-01' })]);

    const start = Date.UTC(2021, 0, 1);
    const prices = Array.from({ length: 1500 }, (_, i) =>
      price({
        date: new Date(start + i * 86_400_000).toISOString().slice(0, 10) as never,
        closePrice: 100 + i,
        // GraphQL would refuse this source; the database refuses it in the second chunk.
        ...(i === 1400 && { source: 'BOGUS' as never }),
      }),
    );
    await expect(provider.uploadPoalimSecurityPrices(prices)).rejects.toThrow();

    expect(await storedPrices()).toMatchObject([{ price_date: '2020-01-01' }]);
  });
});

describe('restatements', () => {
  it('holds back differing history closes, stores the new dates and reports the restatement', async () => {
    await insertExecution(KEY_A, '2025-06-02', BUY);
    await provider.uploadPoalimSecurityPrices(series(100));
    const before = await stamps();
    await sleep(5);

    const result = await provider.uploadPoalimSecurityPrices([
      ...series(50),
      price({ date: NEXT_DATE, closePrice: 51 }),
    ]);

    expect(result).toMatchObject({ inserted: 1, updated: 0, unchanged: 0 });
    expect(result.pendingRestatements).toEqual([
      {
        id: expect.any(String),
        securityKey: KEY_A,
        firstDetectedAt: expect.any(Date),
        lastDetectedAt: expect.any(Date),
        lastChangedDate: '2026-01-07',
        fetchFrom: '2025-06-02',
        impliedRatio: 0.5,
        changedCount: 3,
        changes: SERIES_DATES.map(date => ({ date, storedPrice: 100, newPrice: 50 })),
      },
    ]);
    expect(await storedPrices()).toMatchObject([
      { price_date: '2026-01-05', close_price: '100' },
      { price_date: '2026-01-06', close_price: '100' },
      { price_date: '2026-01-07', close_price: '100' },
      { price_date: NEXT_DATE, close_price: '51' },
    ]);
    expect(await restatementRecords()).toMatchObject([
      {
        security_key: KEY_A,
        first_changed_date: '2026-01-05',
        last_changed_date: '2026-01-07',
        changed_count: 3,
        implied_ratio: '0.5',
        applied_at: null,
      },
    ]);

    // The held-back closes keep their fetched_at and their basis.
    const after = await stamps();
    for (const date of SERIES_DATES) {
      expect(after[date]).toEqual(before[date]);
    }
  });

  it('writes the new dates of the detecting upload under the new restatement, at its detection time', async () => {
    const { restatement } = await firstRewrite();

    const next = (await stamps())[NEXT_DATE];
    expect(next.basis_restatement_id).toBe(restatement.id);
    expect(next.fetched_at).toEqual(restatement.firstDetectedAt);
  });

  it('tags a history close replacing a last known price with the newest restatement', async () => {
    await provider.uploadPoalimSecurityPrices([
      price({ date: '2026-02-27', source: 'LAST_KNOWN', closePrice: 300 }),
    ]);
    const { restatement } = await firstRewrite();

    await provider.uploadPoalimSecurityPrices([price({ date: '2026-02-27', closePrice: 150 })]);

    expect((await stamps())['2026-02-27'].basis_restatement_id).toBe(restatement.id);
  });

  it('re-stamps a kept price sent again unchanged, and keeps its basis', async () => {
    const { restatement } = await firstRewrite();
    const before = await stamps();
    await sleep(5);

    // The kept close of the first date, sent again as it is stored.
    const result = await provider.uploadPoalimSecurityPrices([price({ closePrice: 100 })]);

    expect(result).toMatchObject({ unchanged: 1, pendingRestatements: [{ id: restatement.id }] });
    const after = (await stamps())['2026-01-05'];
    expect(after.basis_restatement_id).toBeNull();
    expect(after.fetched_at.getTime()).toBeGreaterThan(before['2026-01-05'].fetched_at.getTime());
  });

  it('only moves the last detection time when kept closes differ again', async () => {
    await firstRewrite();
    const [first] = await restatementRecords();
    await sleep(5);

    const result = await provider.uploadPoalimSecurityPrices([
      price({ date: '2026-01-06', closePrice: 50 }),
    ]);

    const records = await restatementRecords();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      id: first.id,
      first_detected_at: first.first_detected_at,
      first_changed_date: '2026-01-05',
      last_changed_date: '2026-01-07',
      changed_count: 3,
      implied_ratio: '0.5',
      changes: first.changes,
    });
    expect(records[0].last_detected_at.getTime()).toBeGreaterThan(
      first.last_detected_at.getTime(),
    );
    expect(result.pendingRestatements).toHaveLength(1);
  });

  it('opens a second restatement from closes written under the first, with their ratio alone', async () => {
    const { restatement: first } = await firstRewrite();
    await sleep(5);

    // The bank rewrites again, by 0.5, while the first is still open: the kept closes differ
    // again (now by 0.25), and the close written under the first differs by 0.5.
    const result = await provider.uploadPoalimSecurityPrices([
      ...series(25),
      price({ date: NEXT_DATE, closePrice: 25.5 }),
    ]);

    const records = await restatementRecords();
    expect(records).toMatchObject([
      { id: first.id, implied_ratio: '0.5', changed_count: 3, applied_at: null },
      {
        implied_ratio: '0.5',
        first_changed_date: NEXT_DATE,
        last_changed_date: NEXT_DATE,
        changed_count: 1,
        changes: [{ date: NEXT_DATE, storedPrice: 51, newPrice: 25.5 }],
        applied_at: null,
      },
    ]);
    expect(records[0].last_detected_at.getTime()).toBeGreaterThan(
      first.lastDetectedAt.getTime(),
    );
    expect(result.pendingRestatements.map(r => r.id)).toEqual([first.id, records[1].id]);
  });

  it('keeps reporting a skipped restatement, with its stored changes, when nothing differs any more', async () => {
    await firstRewrite();

    // Skipped: the next scrape brings only dates stored after the rewrite.
    const result = await provider.uploadPoalimSecurityPrices([
      price({ date: NEXT_DATE, closePrice: 51 }),
    ]);

    expect(result).toMatchObject({ unchanged: 1 });
    expect(result.pendingRestatements).toMatchObject([
      {
        securityKey: KEY_A,
        changedCount: 3,
        changes: SERIES_DATES.map(date => ({ date, storedPrice: 100, newPrice: 50 })),
      },
    ]);
  });

  it('reports the open restatements on an empty upload too', async () => {
    const { restatement } = await firstRewrite();

    expect(await provider.uploadPoalimSecurityPrices([])).toMatchObject({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [{ id: restatement.id, securityKey: KEY_A }],
    });
  });

  it('stamps detection and prices with the time the owner lock was taken, not the transaction start', async () => {
    await provider.uploadPoalimSecurityPrices(series(100));

    // Another session holds the owner lock while the detecting upload starts and queues for it.
    const holder = await pool.connect();
    let released: string;
    let upload: Promise<unknown> | undefined;
    let failed = false;
    try {
      await holder.query('BEGIN');
      await holder.query(
        `SELECT pg_advisory_xact_lock(hashtext('poalim_security_prices:' || $1::text))`,
        [TEST_OWNER_ID],
      );
      upload = provider.uploadPoalimSecurityPrices([
        ...series(50),
        price({ date: NEXT_DATE, closePrice: 51 }),
      ]);
      await waitForOwnerLockWaiter();
      const { rows } = await holder.query<{ released: string }>(
        'SELECT clock_timestamp()::text AS released',
      );
      released = rows[0].released;
      await holder.query('COMMIT');
      await upload;
    } catch (error) {
      failed = true;
      await holder.query('ROLLBACK').catch(() => {});
      await upload?.catch(() => {});
      throw error;
    } finally {
      holder.release(failed);
    }

    // The upload's transaction began before it queued for the lock, so before the release:
    // now() would be earlier than the release, the lock time is later.
    const { rows } = await pool.query<{ detected_after: boolean; fetched_at_is_detection: boolean }>(
      `SELECT r.first_detected_at > $2::timestamptz AS detected_after,
              p.fetched_at = r.first_detected_at AND r.last_detected_at = r.first_detected_at
                AS fetched_at_is_detection
       FROM accounter_schema.poalim_security_price_restatements r
       INNER JOIN accounter_schema.poalim_security_prices p
         ON p.owner_id = r.owner_id AND p.security_key = r.security_key AND p.price_date = $3
       WHERE r.owner_id = $1`,
      [TEST_OWNER_ID, released, NEXT_DATE],
    );
    expect(rows).toEqual([{ detected_after: true, fetched_at_is_detection: true }]);
  });

  it('only lets a price take a restatement of its own security as its basis', async () => {
    const { restatement } = await firstRewrite();
    await provider.uploadPoalimSecurityPrices([price({ securityKey: KEY_B })]);

    await expect(
      pool.query(
        `UPDATE accounter_schema.poalim_security_prices
         SET basis_restatement_id = $3
         WHERE owner_id = $1 AND security_key = $2`,
        [TEST_OWNER_ID, KEY_B, restatement.id],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('offers a key known only from its stored prices from its oldest close, but never targets it', async () => {
    // The owner's executions start after KEY_A's oldest stored close, and none is of KEY_A.
    await insertExecution(KEY_B, '2026-01-06', BUY);
    const { restatement } = await firstRewrite();

    expect(restatement.fetchFrom).toBe('2026-01-05');
    // Fetched from the pending restatements, not from the targets.
    expect(await provider.getPoalimSecurityPriceTargets()).toEqual([
      { securityKey: KEY_B, fetchFrom: '2026-01-06' },
    ]);
    // A history fetched from there can be applied.
    await expect(
      provider.applyPoalimSecurityPriceRestatements([
        { securityKey: KEY_A, basedOnRestatementId: restatement.id, prices: series(50) },
      ]),
    ).resolves.toMatchObject({ updated: 3 });
  });

  it('offers a price-only key from its oldest close when only a later close changed', async () => {
    // No executions and no portfolio row anywhere: only stored closes on two dates.
    await provider.uploadPoalimSecurityPrices([
      price({ securityKey: KEY_C, date: '2026-01-05' }),
      price({ securityKey: KEY_C, date: '2026-01-06' }),
    ]);
    const { pendingRestatements } = await provider.uploadPoalimSecurityPrices([
      price({ securityKey: KEY_C, date: '2026-01-06', closePrice: 50 }),
    ]);

    expect(pendingRestatements).toMatchObject([
      { securityKey: KEY_C, lastChangedDate: '2026-01-06', fetchFrom: '2026-01-05' },
    ]);
  });

  it('offers the full history from the oldest stored close when it is older than the first trade', async () => {
    await insertExecution(KEY_A, '2026-01-06', BUY);
    const { restatement } = await firstRewrite();
    expect(restatement.fetchFrom).toBe('2026-01-05');
  });

  describe('applyPoalimSecurityPriceRestatements', () => {
    const apply = (basedOnRestatementId: string, prices: PoalimSecurityPriceInput[]) =>
      provider.applyPoalimSecurityPriceRestatements([
        { securityKey: KEY_A, basedOnRestatementId, prices },
      ]);

    it('replaces the history, keeps last known prices and closes the open restatements up to the given one', async () => {
      await provider.uploadPoalimSecurityPrices([
        price({ date: '2026-01-02', closePrice: 100 }),
        price({ date: '2026-02-27', closePrice: 300, source: 'LAST_KNOWN' }),
      ]);
      await firstRewrite();
      const second = await provider.uploadPoalimSecurityPrices([
        ...series(25),
        price({ date: NEXT_DATE, closePrice: 25.5 }),
      ]);
      const [first, newest] = second.pendingRestatements;
      // Another security's open restatement stays open.
      await firstRewrite(KEY_B);

      const result = await apply(newest.id, [
        price({ date: '2026-01-02', closePrice: 25 }),
        price({ date: '2026-01-05', closePrice: 25 }),
        price({ date: '2026-01-06', closePrice: 100 }),
        price({ date: '2026-01-07', closePrice: 25 }),
        price({ date: NEXT_DATE, closePrice: 25.5 }),
        price({ date: '2026-01-09', closePrice: 26 }),
      ]);

      expect(result).toEqual({ inserted: 1, updated: 4, unchanged: 1, removed: 0 });
      expect(await storedPrices()).toMatchObject([
        { price_date: '2026-01-02', close_price: '25', source: 'HISTORY' },
        { price_date: '2026-01-05', close_price: '25', source: 'HISTORY' },
        { price_date: '2026-01-06', close_price: '100', source: 'HISTORY' },
        { price_date: '2026-01-07', close_price: '25', source: 'HISTORY' },
        { price_date: NEXT_DATE, close_price: '25.5', source: 'HISTORY' },
        { price_date: '2026-01-09', close_price: '26', source: 'HISTORY' },
        { price_date: '2026-02-27', close_price: '300', source: 'LAST_KNOWN' },
      ]);
      // Every applied close is written under the restatement the apply is based on.
      const after = await stamps();
      for (const date of ['2026-01-02', '2026-01-05', '2026-01-06', '2026-01-07', NEXT_DATE]) {
        expect(after[date].basis_restatement_id).toBe(newest.id);
      }
      expect(after['2026-02-27'].basis_restatement_id).toBeNull();
      // Other securities are untouched.
      expect(await storedPrices(KEY_B)).toMatchObject([
        { close_price: '100' },
        { close_price: '100' },
        { close_price: '100' },
        { close_price: '51' },
      ]);

      const records = await restatementRecords();
      const byId = new Map(records.map(record => [record.id, record]));
      expect(byId.get(first.id)!.applied_at).not.toBeNull();
      expect(byId.get(newest.id)!.applied_at).not.toBeNull();
      expect(records.filter(record => record.security_key === KEY_B)).toMatchObject([
        { applied_at: null },
      ]);
    });

    it('lets a history close replace a last known price of the same date', async () => {
      await provider.uploadPoalimSecurityPrices([
        price({ date: '2026-02-27', closePrice: 300, source: 'LAST_KNOWN' }),
      ]);
      const { restatement } = await firstRewrite();

      await apply(restatement.id, [
        ...series(50),
        price({ date: '2026-02-27', closePrice: 150 }),
      ]);

      expect(await storedPrices()).toMatchObject([
        { close_price: '50' },
        { close_price: '50' },
        { close_price: '50' },
        { price_date: '2026-02-27', close_price: '150', source: 'HISTORY' },
      ]);
    });

    it('leaves the next upload of the same values clean', async () => {
      const { restatement } = await firstRewrite();
      await apply(restatement.id, [...series(50), price({ date: NEXT_DATE, closePrice: 51 })]);

      expect(
        await provider.uploadPoalimSecurityPrices([
          ...series(50),
          price({ date: NEXT_DATE, closePrice: 51 }),
        ]),
      ).toEqual({ ...EMPTY_UPLOAD, unchanged: 4 });
    });

    it('keeps a later close an upload stored while the history was being fetched', async () => {
      const { restatement } = await firstRewrite();
      // The scraper fetches the full history up to NEXT_DATE; meanwhile an upload stores the
      // next day's close. It is a new date, so no restatement.
      const meanwhile = await provider.uploadPoalimSecurityPrices([
        price({ date: '2026-01-09', closePrice: 52 }),
      ]);
      expect(meanwhile).toMatchObject({ inserted: 1, pendingRestatements: [{ id: restatement.id }] });
      const kept = (await stamps())['2026-01-09'];

      const result = await apply(restatement.id, [
        ...series(50),
        price({ date: NEXT_DATE, closePrice: 51 }),
      ]);

      expect(result).toEqual({ inserted: 0, updated: 3, unchanged: 1, removed: 0 });
      expect(await storedPrices()).toMatchObject([
        { price_date: '2026-01-05', close_price: '50' },
        { price_date: '2026-01-06', close_price: '50' },
        { price_date: '2026-01-07', close_price: '50' },
        { price_date: NEXT_DATE, close_price: '51' },
        { price_date: '2026-01-09', close_price: '52' },
      ]);
      // Left exactly as the upload wrote it.
      expect((await stamps())['2026-01-09']).toEqual(kept);
    });

    it('refuses a stale fetch: the bank rewrote again after the restatement offered', async () => {
      const { restatement: offered } = await firstRewrite();
      await provider.uploadPoalimSecurityPrices([price({ date: NEXT_DATE, closePrice: 25.5 })]);

      await expect(apply(offered.id, series(50))).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
      expect(await restatementRecords()).toMatchObject([
        { applied_at: null },
        { applied_at: null },
      ]);
    });

    it('refuses a restatement that is not open, or not of the key', async () => {
      const { restatement } = await firstRewrite();
      const { restatement: other } = await firstRewrite(KEY_B);

      // Another key's restatement.
      await expect(apply(other.id, series(50))).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });

      // An applied one.
      await apply(restatement.id, series(50));
      await expect(apply(restatement.id, series(50))).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
    });

    it('refuses no prices, a last known price, a key listed twice and a history starting late or ending short, and changes nothing', async () => {
      const { restatement } = await firstRewrite();

      await expect(apply(restatement.id, [])).rejects.toMatchObject({
        extensions: { code: 'BAD_USER_INPUT' },
      });
      await expect(
        apply(restatement.id, [price({ source: 'LAST_KNOWN' })]),
      ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });
      // A last known price, even next to the history closes: the apply takes closes only.
      await expect(
        apply(restatement.id, [
          ...series(50),
          price({ date: '2026-02-27', closePrice: 300, source: 'LAST_KNOWN' }),
        ]),
      ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });
      await expect(
        provider.applyPoalimSecurityPriceRestatements([
          { securityKey: KEY_A, basedOnRestatementId: restatement.id, prices: series(50) },
          { securityKey: KEY_A, basedOnRestatementId: restatement.id, prices: series(50) },
        ]),
      ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });
      // Starts after the oldest stored close: it would drop that date.
      await expect(
        apply(restatement.id, [price({ date: '2026-01-06', closePrice: 50 })]),
      ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });
      // Ends on 2026-01-06, before the close of 2026-01-07 stored before the rewrite: it would
      // stay on the old basis with no open restatement left to report it.
      await expect(
        apply(restatement.id, [
          price({ date: '2026-01-05', closePrice: 50 }),
          price({ date: '2026-01-06', closePrice: 50 }),
        ]),
      ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });

      expect(await storedPrices()).toMatchObject([
        { close_price: '100' },
        { close_price: '100' },
        { close_price: '100' },
        { close_price: '51' },
      ]);
      expect(await restatementRecords()).toMatchObject([{ applied_at: null }]);
    });

    it('rolls back the whole apply when a later chunk fails', async () => {
      const start = Date.UTC(2020, 0, 1);
      const history = (closePrice: number) =>
        Array.from({ length: 1500 }, (_, i) =>
          price({
            date: new Date(start + i * 86_400_000).toISOString().slice(0, 10) as never,
            closePrice,
          }),
        );
      await provider.uploadPoalimSecurityPrices(history(100));
      const { pendingRestatements } = await provider.uploadPoalimSecurityPrices(history(50));

      await expect(
        apply(
          pendingRestatements[0].id,
          history(50).map((row, i) => (i === 1400 ? { ...row, source: 'BOGUS' as never } : row)),
        ),
      ).rejects.toThrow();

      const stored = await storedPrices();
      expect(stored).toHaveLength(1500);
      expect(stored.every(row => row.close_price === '100')).toBe(true);
      expect(await restatementRecords()).toMatchObject([{ applied_at: null }]);
    });
  });
});

// ── Other owners ────────────────────────────────────────────────────────────────

describe('another owner with the same security', () => {
  const OTHER_OWNER_ID = '00000000-0000-0000-0000-0000000005ee';
  let otherRestatementId: string;

  beforeEach(async () => {
    await pool.query(
      `INSERT INTO accounter_schema.financial_entities (id, name)
       VALUES ($1, 'poalim-security-prices-test-other-owner')
       ON CONFLICT (id) DO NOTHING`,
      [OTHER_OWNER_ID],
    );
    await pool.query(
      `INSERT INTO accounter_schema.businesses (id, owner_id)
       VALUES ($1, $1)
       ON CONFLICT (id) DO NOTHING`,
      [OTHER_OWNER_ID],
    );
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO accounter_schema.poalim_security_price_restatements
         (owner_id, security_key, first_changed_date, last_changed_date, changed_count,
          implied_ratio, changes)
       VALUES ($1, $2, '2026-01-05', '2026-01-05', 1, 0.5,
               '[{"date": "2026-01-05", "storedPrice": 1554, "newPrice": 777}]')
       RETURNING id`,
      [OTHER_OWNER_ID, KEY_A],
    );
    otherRestatementId = rows[0].id;
    await pool.query(
      `INSERT INTO accounter_schema.poalim_security_prices
         (owner_id, security_key, price_date, close_price, currency_code, currency_divider, source,
          basis_restatement_id)
       VALUES ($1, $2, '2026-01-05', 777, 'USD', 1, 'HISTORY', NULL),
              ($1, $2, '2026-03-03', 777, 'USD', 1, 'HISTORY', $3::uuid)`,
      [OTHER_OWNER_ID, KEY_A, otherRestatementId],
    );
    await pool.query(
      `INSERT INTO accounter_schema.poalim_securities_transactions
         (owner_id, bank_number, branch_number, account_number, security, trade_date, trade_type,
          transaction_type)
       VALUES ($1, 12, 615, 100000, $2, '2020-01-01', $3, $3)`,
      [OTHER_OWNER_ID, KEY_C, BUY],
    );
  });

  afterEach(async () => {
    // The other owner's rows cascade with it.
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OTHER_OWNER_ID]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [
      OTHER_OWNER_ID,
    ]);
  });

  async function otherOwnerPrices() {
    const { rows } = await pool.query<{
      price_date: string;
      close_price: string;
      fetched_at: Date;
      basis_restatement_id: string | null;
    }>(
      `SELECT to_char(price_date, 'YYYY-MM-DD') AS price_date, close_price::text AS close_price,
              fetched_at, basis_restatement_id
       FROM accounter_schema.poalim_security_prices
       WHERE owner_id = $1
       ORDER BY price_date`,
      [OTHER_OWNER_ID],
    );
    return rows;
  }

  it('neither reads nor touches its prices or restatements on upload', async () => {
    const otherPrices = await otherOwnerPrices();
    const otherRecords = await restatementRecords(OTHER_OWNER_ID);

    // Its restatement of the key is not this owner's basis.
    expect(await provider.uploadPoalimSecurityPrices([price()])).toEqual({
      ...EMPTY_UPLOAD,
      inserted: 1,
    });
    expect((await stamps())['2026-01-05'].basis_restatement_id).toBeNull();
    // Same key, same date, another price: compared with this owner's price only.
    const result = await provider.uploadPoalimSecurityPrices([price({ closePrice: 50 })]);
    expect(result.pendingRestatements).toMatchObject([{ securityKey: KEY_A, impliedRatio: 0.5 }]);
    expect(result.pendingRestatements[0].id).not.toBe(otherRestatementId);
    // A price it has, sent by this owner: it is not confirmed.
    await provider.uploadPoalimSecurityPrices([price({ date: '2026-03-03', closePrice: 777 })]);

    expect(await otherOwnerPrices()).toEqual(otherPrices);
    expect(await restatementRecords(OTHER_OWNER_ID)).toEqual(otherRecords);
    expect(await restatementRecords()).toHaveLength(1);
  });

  it('neither reads nor touches its prices or restatements on apply', async () => {
    const otherPrices = await otherOwnerPrices();
    const otherRecords = await restatementRecords(OTHER_OWNER_ID);

    // Its open restatement is not one of this owner's.
    await expect(
      provider.applyPoalimSecurityPriceRestatements([
        { securityKey: KEY_A, basedOnRestatementId: otherRestatementId, prices: [price()] },
      ]),
    ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });

    await provider.uploadPoalimSecurityPrices([price()]);
    const { pendingRestatements } = await provider.uploadPoalimSecurityPrices([
      price({ closePrice: 50 }),
    ]);
    const result = await provider.applyPoalimSecurityPriceRestatements([
      {
        securityKey: KEY_A,
        basedOnRestatementId: pendingRestatements[0].id,
        prices: [price({ closePrice: 50 })],
      },
    ]);

    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, removed: 0 });
    expect(await otherOwnerPrices()).toEqual(otherPrices);
    expect(await restatementRecords(OTHER_OWNER_ID)).toEqual(otherRecords);
  });

  it('cannot lend its restatement as the basis of a price of this owner', async () => {
    await provider.uploadPoalimSecurityPrices([price()]);

    await expect(
      pool.query(
        `UPDATE accounter_schema.poalim_security_prices
         SET basis_restatement_id = $3
         WHERE owner_id = $1 AND security_key = $2`,
        [TEST_OWNER_ID, KEY_A, otherRestatementId],
      ),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('leaves its keys and history out of the targets', async () => {
    await insertExecution(KEY_A, '2024-03-10', BUY);

    expect(await provider.getPoalimSecurityPriceTargets()).toEqual([
      { securityKey: KEY_A, fetchFrom: '2024-03-10' },
    ]);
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
