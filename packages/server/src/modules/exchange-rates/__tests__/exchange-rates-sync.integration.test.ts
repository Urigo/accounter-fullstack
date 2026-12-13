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

// `fiat_exchange_rates` is global, so the test only ever writes dates in 1901: far before any real
// or fixture rate, and apart from the 1900 rows of the fiat-exchange provider test.
const FIRST = '1901-03-04' as TimelessDateString;
const SECOND = '1901-03-05' as TimelessDateString;
const THIRD = '1901-03-06' as TimelessDateString;
const NOW = new Date('1901-03-07T10:00:00Z');

function rate(date: TimelessDateString, currency: string, value: string, unitMult = 0) {
  return { date, currency, rate: value, series: `RER_${currency}_ILS`, unitMult };
}

const HISTORY: BoiExchangeRate[] = [
  rate(FIRST, 'USD', '3.291'),
  rate(FIRST, 'JPY', '0.020436', 2),
  rate(FIRST, 'CHF', '4.105'),
  rate(SECOND, 'USD', '3.289'),
  rate(THIRD, 'USD', '3.269'),
];

let pool: Pool;
let dbProvider: DBProvider;

const TEST_DATES = `exchange_date BETWEEN '1901-01-01' AND '1901-12-31'`;

async function clearTestRows() {
  await pool.query(`DELETE FROM accounter_schema.fiat_exchange_rates WHERE ${TEST_DATES}`);
  await pool.query(`DELETE FROM accounter_schema.fiat_exchange_rate_revisions WHERE ${TEST_DATES}`);
}

async function testRows() {
  const { rows } = await pool.query(
    `SELECT exchange_date, currency, rate, source FROM accounter_schema.fiat_exchange_rates
     WHERE ${TEST_DATES}
     ORDER BY exchange_date, currency`,
  );
  return rows;
}

async function testRevisions() {
  const { rows } = await pool.query(
    `SELECT exchange_date, currency, previous_rate, previous_source, new_rate, new_source
     FROM accounter_schema.fiat_exchange_rate_revisions
     WHERE ${TEST_DATES}
     ORDER BY id`,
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
  it('backfills the fetched rates, then is a no-op on re-run', async () => {
    const { client, sync } = createSync(() => HISTORY);

    const first = await sync.sync({ full: true, now: NOW });
    expect(client.fetchRates).toHaveBeenCalledWith('2010-01-01');
    expect(first).toMatchObject({ inserted: 5, confirmed: 0, revisions: [], skipped: false });
    expect(await testRows()).toEqual([
      { exchange_date: FIRST, currency: 'CHF', rate: '4.105', source: 'BOI' },
      { exchange_date: FIRST, currency: 'JPY', rate: '0.020436', source: 'BOI' },
      { exchange_date: FIRST, currency: 'USD', rate: '3.291', source: 'BOI' },
      { exchange_date: SECOND, currency: 'USD', rate: '3.289', source: 'BOI' },
      { exchange_date: THIRD, currency: 'USD', rate: '3.269', source: 'BOI' },
    ]);

    const again = await sync.sync({ full: true, now: NOW });
    expect(again).toMatchObject({ inserted: 0, confirmed: 0, revisions: [], skipped: false });
    expect(await testRevisions()).toEqual([]);
  });

  it('adds a currency that arrives for a stored date', async () => {
    const rates = { current: HISTORY };
    const { sync } = createSync(() => rates.current);
    await sync.sync({ full: true, now: NOW });

    rates.current = [...HISTORY, rate(SECOND, 'EUR', '3.5757')];
    const result = await sync.sync({ full: true, now: NOW });
    expect(result).toMatchObject({ inserted: 1, revisions: [] });
    expect((await testRows()).filter(row => row.exchange_date === SECOND)).toEqual([
      { exchange_date: SECOND, currency: 'EUR', rate: '3.5757', source: 'BOI' },
      { exchange_date: SECOND, currency: 'USD', rate: '3.289', source: 'BOI' },
    ]);
  });

  it('replaces a rate that differs from BOI, keeping the previous value', async () => {
    const rates = { current: HISTORY };
    const { sync } = createSync(() => rates.current);
    await sync.sync({ full: true, now: NOW });

    rates.current = [rate(FIRST, 'USD', '3.3'), ...HISTORY.slice(1)];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await sync.sync({ full: true, now: NOW });
      expect(result).toMatchObject({ inserted: 0, confirmed: 0, skipped: false });
      expect(result.revisions).toEqual([
        { date: FIRST, currency: 'USD', previousRate: '3.291', previousSource: 'BOI', rate: '3.3' },
      ]);
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
    }
    expect((await testRows())[2]).toMatchObject({ currency: 'USD', rate: '3.3' });
    expect(await testRevisions()).toEqual([
      {
        exchange_date: FIRST,
        currency: 'USD',
        previous_rate: '3.291',
        previous_source: 'BOI',
        new_rate: '3.3',
        new_source: 'BOI',
      },
    ]);
  });

  it('confirms or revises rates written through the legacy exchange_rates view', async () => {
    await pool.query(
      `INSERT INTO accounter_schema.exchange_rates (exchange_date, usd, jpy) VALUES ($1, 3.291, 0.0205)`,
      [FIRST],
    );
    const { sync } = createSync(() => HISTORY);

    const result = await sync.sync({ full: true, now: NOW });

    // USD matches BOI's; JPY differs; CHF and the other dates are new
    expect(result).toMatchObject({ inserted: 3, confirmed: 1 });
    expect(result.revisions).toEqual([
      {
        date: FIRST,
        currency: 'JPY',
        previousRate: '0.0205',
        previousSource: 'LEGACY',
        rate: '0.020436',
      },
    ]);
    expect((await testRows()).every(row => row.source === 'BOI')).toBe(true);
    const {
      rows: [legacyView],
    } = await pool.query(
      `SELECT usd, jpy, eur FROM accounter_schema.exchange_rates WHERE exchange_date = $1`,
      [FIRST],
    );
    expect(legacyView).toEqual({ usd: '3.291', jpy: '0.020436', eur: null });
  });

  it("does not store today's rate (Israel's calendar day)", async () => {
    const { sync } = createSync(() => HISTORY);
    // 23:30 UTC on March 5th is already March 6th in Israel
    const result = await sync.sync({ full: true, now: new Date('1901-03-05T23:30:00Z') });
    // three currencies on the first day, USD on the second
    expect(result.inserted).toBe(4);
    expect([...new Set((await testRows()).map(row => row.exchange_date))]).toEqual([FIRST, SECOND]);
  });

  it('fetches incrementally from the latest stored BOI date', async () => {
    const { client, sync } = createSync(() => []);
    const {
      rows: [{ latest }],
    } = await pool.query(
      `SELECT to_char(max(exchange_date), 'YYYY-MM-DD') AS latest
       FROM accounter_schema.fiat_exchange_rates WHERE source = 'BOI'`,
    );

    const result = await sync.sync({ now: NOW });

    const [startPeriod] = client.fetchRates.mock.calls[0] as unknown as [string];
    if (latest && latest > '2010-01-08') {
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
    expect(after?.exchange_date).toBe(THIRD);
    expect(after?.rates.get('USD')).toBe(3.269);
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
