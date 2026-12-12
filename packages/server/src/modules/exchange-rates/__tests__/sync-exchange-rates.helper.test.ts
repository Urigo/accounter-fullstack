import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBoiExchangeRatesCsv } from '../../app-providers/boi-exchange-rates-client.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  buildExchangeRateRows,
  exchangeRatesSyncStart,
  planExchangeRateWrites,
  type FiatExchangeRateRow,
  type StoredFiatExchangeRate,
} from '../helpers/sync-exchange-rates.helper.js';

const FIXTURE = readFileSync(new URL('./fixtures/boi-exchange-rates.csv', import.meta.url), 'utf8');
const date = (value: string) => value as TimelessDateString;

function row(exchangeDate: string, currency: string, rate: string): FiatExchangeRateRow {
  return {
    exchangeDate: date(exchangeDate),
    currency,
    rate,
    sourceSeries: `RER_${currency}_ILS`,
    unitMult: currency === 'JPY' ? 2 : 0,
  };
}

function stored(
  exchangeDate: string,
  currency: string,
  rate: string,
  source = 'BOI',
): StoredFiatExchangeRate {
  return { exchange_date: date(exchangeDate), currency, rate, source };
}

describe('exchangeRatesSyncStart', () => {
  it('fetches the whole history when no BOI rate is stored', () => {
    expect(exchangeRatesSyncStart(null)).toBe('1948-01-01');
  });

  it('re-fetches a week before the latest stored BOI date', () => {
    expect(exchangeRatesSyncStart(date('2026-12-03'))).toBe('2026-11-26');
  });

  it('never starts before the history start', () => {
    expect(exchangeRatesSyncStart(date('1948-01-03'))).toBe('1948-01-01');
  });
});

describe('buildExchangeRateRows', () => {
  const rates = parseBoiExchangeRatesCsv(FIXTURE);

  it('keeps one row per date and currency, oldest first, and drops today', () => {
    const rows = buildExchangeRateRows(rates, date('2026-12-08'));
    // the retired DEM and ECU rates, then 14 currencies on each of two days
    expect(rows).toHaveLength(2 + 14 * 2);
    expect(rows.slice(0, 2).map(r => [r.exchangeDate, r.currency])).toEqual([
      ['1998-12-31', 'XEU'],
      ['2002-01-25', 'DEM'],
    ]);
    expect(rows.some(r => r.exchangeDate >= '2026-12-08')).toBe(false);
    expect(rows.find(r => r.exchangeDate === '2026-12-04' && r.currency === 'JPY')).toEqual({
      exchangeDate: '2026-12-04',
      currency: 'JPY',
      rate: '0.020436',
      sourceSeries: 'RER_JPY_ILS',
      unitMult: 2,
    });
  });

  it('keeps every past date', () => {
    expect(buildExchangeRateRows(rates, date('2026-12-09'))).toHaveLength(2 + 14 * 3);
  });

  it('keeps the last of duplicate rates and normalizes their decimals', () => {
    const rows = buildExchangeRateRows(
      [
        { date: date('2025-07-01'), currency: 'USD', rate: '3.3', series: 'RER_USD_ILS', unitMult: 0 },
        { date: date('2025-07-01'), currency: 'USD', rate: '3.4500', series: 'RER_USD_ILS', unitMult: 0 },
      ],
      date('2026-01-01'),
    );
    expect(rows).toEqual([row('2025-07-01', 'USD', '3.45')]);
  });

  it('returns no rows for no rates', () => {
    expect(buildExchangeRateRows([], date('2026-12-08'))).toEqual([]);
  });
});

describe('planExchangeRateWrites', () => {
  it('inserts new dates and currencies', () => {
    const rows = [row('2026-12-04', 'USD', '3.291'), row('2026-12-04', 'CHF', '4.1')];
    expect(planExchangeRateWrites(rows, [stored('2026-12-04', 'USD', '3.291')])).toEqual({
      writes: [rows[1]],
      inserted: 1,
      confirmed: 0,
      revisions: [],
    });
  });

  it('writes nothing for BOI rates already stored with the same value', () => {
    const rows = [row('2026-12-04', 'USD', '3.291'), row('2026-12-04', 'JPY', '0.020436')];
    expect(
      planExchangeRateWrites(rows, [
        // numeric columns of the old table came back with their scale
        stored('2026-12-04', 'USD', '3.2910'),
        stored('2026-12-04', 'JPY', '0.020436'),
      ]),
    ).toEqual({ writes: [], inserted: 0, confirmed: 0, revisions: [] });
  });

  it('relabels a matching rate of another source as confirmed by BOI', () => {
    const rows = [row('2026-12-04', 'SEK', '0.316')];
    expect(planExchangeRateWrites(rows, [stored('2026-12-04', 'SEK', '0.3160', 'LEGACY')])).toEqual(
      { writes: rows, inserted: 0, confirmed: 1, revisions: [] },
    );
  });

  it('replaces and reports a stored rate that differs', () => {
    const rows = [row('2026-12-04', 'USD', '3.291'), row('2026-12-04', 'EUR', '3.5587')];
    const result = planExchangeRateWrites(rows, [
      stored('2026-12-04', 'USD', '3.300', 'LEGACY'),
      stored('2026-12-04', 'EUR', '3.5587'),
    ]);
    expect(result.writes).toEqual([rows[0]]);
    expect(result.revisions).toEqual([
      {
        date: '2026-12-04',
        currency: 'USD',
        previousRate: '3.3',
        previousSource: 'LEGACY',
        rate: '3.291',
      },
    ]);
  });

  it('leaves a stored currency BOI did not return alone', () => {
    const rows = [row('2026-12-04', 'USD', '3.291')];
    expect(
      planExchangeRateWrites(rows, [
        stored('2026-12-04', 'USD', '3.291'),
        stored('2026-12-04', 'EUR', '3.5587', 'UPLOAD'),
      ]),
    ).toEqual({ writes: [], inserted: 0, confirmed: 0, revisions: [] });
  });
});
