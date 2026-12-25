import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../__tests__/helpers/db-migrations.js';
import {
  createDroppablePool,
  uncaughtExceptionsDuring,
} from '../../../__tests__/helpers/lost-connection.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  BoiExchangeRate,
  BoiExchangeRatesClient,
} from '../../app-providers/boi-exchange-rates-client.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { ExchangeRatesSyncProvider } from '../providers/exchange-rates-sync.provider.js';
import { FiatExchangeProvider } from '../providers/fiat-exchange.provider.js';

// `exchange_rates` is global, so the test only ever writes dates in 1901: far before any real or
// fixture rate, and apart from the 1900 rows of the fiat-exchange provider test.
const FIRST = '1901-03-04' as TimelessDateString;
const SECOND = '1901-03-05' as TimelessDateString;
const THIRD = '1901-03-06' as TimelessDateString;
const NOW = new Date('1901-03-07T10:00:00Z');

function rate(date: TimelessDateString, currency: BoiExchangeRate['currency'], value: number) {
  return { date, currency, rate: value };
}

const HISTORY: BoiExchangeRate[] = [
  rate(FIRST, 'USD', 3.291),
  rate(FIRST, 'JPY', 2.0436 / 100),
  rate(SECOND, 'USD', 3.289),
  rate(THIRD, 'USD', 3.269),
];

let pool: Pool;
let dbProvider: DBProvider;

async function clearTestRows() {
  await pool.query(
    `DELETE FROM accounter_schema.exchange_rates
     WHERE exchange_date BETWEEN '1901-01-01' AND '1901-12-31'`,
  );
}

async function testRows() {
  const { rows } = await pool.query(
    `SELECT exchange_date, usd, eur, jpy FROM accounter_schema.exchange_rates
     WHERE exchange_date BETWEEN '1901-01-01' AND '1901-12-31'
     ORDER BY exchange_date`,
  );
  return rows;
}

function createSync(rates: () => BoiExchangeRate[]) {
  const client = { fetchRates: vi.fn(async () => rates()) };
  const sync = new ExchangeRatesSyncProvider(
    dbProvider,
    client as unknown as BoiExchangeRatesClient,
  );
  return { client, sync };
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  dbProvider = new DBProvider(pool);
});

beforeEach(clearTestRows);

afterAll(clearTestRows);

describe('ExchangeRatesSyncProvider', () => {
  it('backfills, is a no-op on re-run, then fills NULL columns', async () => {
    const rates = { current: HISTORY };
    const { client, sync } = createSync(() => rates.current);

    const first = await sync.sync({ full: true, now: NOW });
    expect(client.fetchRates).toHaveBeenCalledWith('2010-01-01');
    expect(first).toMatchObject({ inserted: 3, updated: 0, conflicts: [], skipped: false });
    expect(await testRows()).toEqual([
      { exchange_date: FIRST, usd: '3.291', eur: null, jpy: '0.020436' },
      { exchange_date: SECOND, usd: '3.289', eur: null, jpy: null },
      { exchange_date: THIRD, usd: '3.269', eur: null, jpy: null },
    ]);

    const again = await sync.sync({ full: true, now: NOW });
    expect(again).toMatchObject({ inserted: 0, updated: 0, conflicts: [], skipped: false });

    // EUR arrives for a stored date: only its NULL column is filled
    rates.current = [...HISTORY, rate(SECOND, 'EUR', 3.5757)];
    const filled = await sync.sync({ full: true, now: NOW });
    expect(filled).toMatchObject({ inserted: 0, updated: 1, conflicts: [], skipped: false });
    expect((await testRows())[1]).toEqual({
      exchange_date: SECOND,
      usd: '3.289',
      eur: '3.5757',
      jpy: null,
    });
  });

  it('keeps a stored value that differs from BOI and reports it', async () => {
    const rates = { current: HISTORY };
    const { sync } = createSync(() => rates.current);
    await sync.sync({ full: true, now: NOW });

    rates.current = [rate(FIRST, 'USD', 3.3), ...HISTORY.slice(1)];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await sync.sync({ full: true, now: NOW });
      expect(result).toMatchObject({ inserted: 0, updated: 0, skipped: false });
      expect(result.conflicts).toEqual([
        { date: FIRST, column: 'usd', stored: 3.291, fetched: 3.3 },
      ]);
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
    }
    expect((await testRows())[0].usd).toBe('3.291');
  });

  it("does not store today's rate (Israel's calendar day)", async () => {
    const { sync } = createSync(() => HISTORY);
    // 23:30 UTC on March 5th is already March 6th in Israel
    const result = await sync.sync({ full: true, now: new Date('1901-03-05T23:30:00Z') });
    expect(result.inserted).toBe(2);
    expect((await testRows()).map(row => row.exchange_date)).toEqual([FIRST, SECOND]);
  });

  it('fetches incrementally from the latest stored date', async () => {
    const { client, sync } = createSync(() => []);
    const {
      rows: [{ latest }],
    } = await pool.query(
      `SELECT to_char(max(exchange_date), 'YYYY-MM-DD') AS latest FROM accounter_schema.exchange_rates`,
    );

    const result = await sync.sync({ now: NOW });

    const [startPeriod] = client.fetchRates.mock.calls[0] as unknown as [string];
    if (latest) {
      expect(startPeriod < latest).toBe(true);
    } else {
      expect(startPeriod).toBe('2010-01-01');
    }
    expect(result).toMatchObject({ fromDate: startPeriod, inserted: 0, skipped: false });
  });

  it('makes new rates visible to the next operation at once', async () => {
    const { sync } = createSync(() => HISTORY);
    const before = await new FiatExchangeProvider(dbProvider).getExchangeRatesByDatesLoader.load(
      THIRD,
    );
    expect(before?.exchange_date ?? null).not.toBe(THIRD);

    await sync.sync({ full: true, now: NOW });

    const after = await new FiatExchangeProvider(dbProvider).getExchangeRatesByDatesLoader.load(
      THIRD,
    );
    expect(after).toMatchObject({ exchange_date: THIRD, usd: '3.269' });
  });

  it('skips while another instance holds the sync lock', async () => {
    const { sync } = createSync(() => HISTORY);

    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query("SELECT pg_advisory_xact_lock(hashtext('accounter.exchange_rates_sync'))");
      const result = await sync.sync({ full: true, now: NOW });
      expect(result.skipped).toBe(true);
      expect(await testRows()).toEqual([]);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  it('fails the sync, not the process, when Postgres drops its connection', async () => {
    const droppable = createDroppablePool({ before: 'COMMIT' });
    const sync = new ExchangeRatesSyncProvider(new DBProvider(droppable), {
      fetchRates: async () => HISTORY,
    } as unknown as BoiExchangeRatesClient);

    const uncaught = await uncaughtExceptionsDuring(() =>
      expect(sync.sync({ full: true, now: NOW })).rejects.toThrow(/connection/),
    );
    expect(uncaught).toEqual([]);
    expect(await testRows()).toEqual([]);

    // The next run gets a connection that works
    await sync.sync({ full: true, now: NOW });
    expect(await testRows()).not.toEqual([]);
    await droppable.end();
  });
});
