import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBoiExchangeRatesCsv } from '../../app-providers/boi-exchange-rates-client.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  buildExchangeRateRows,
  exchangeRatesSyncStart,
  planExchangeRateWrites,
  type ExchangeRateRow,
  type StoredExchangeRateRow,
} from '../helpers/sync-exchange-rates.helper.js';

const FIXTURE = readFileSync(new URL('./fixtures/boi-exchange-rates.csv', import.meta.url), 'utf8');
const date = (value: string) => value as TimelessDateString;

function row(exchangeDate: string, values: Partial<ExchangeRateRow> = {}): ExchangeRateRow {
  return {
    exchangeDate: date(exchangeDate),
    usd: null,
    eur: null,
    gbp: null,
    cad: null,
    jpy: null,
    aud: null,
    sek: null,
    ...values,
  };
}

function stored(
  exchangeDate: string,
  values: Partial<Record<keyof ExchangeRateRow, string | null>> = {},
): StoredExchangeRateRow {
  return {
    exchange_date: date(exchangeDate),
    usd: null,
    eur: null,
    gbp: null,
    cad: null,
    jpy: null,
    aud: null,
    sek: null,
    ...values,
  };
}

describe('exchangeRatesSyncStart', () => {
  it('backfills from 2010 on an empty table', () => {
    expect(exchangeRatesSyncStart(null)).toBe('2010-01-01');
  });

  it('re-fetches a week before the latest stored date', () => {
    expect(exchangeRatesSyncStart(date('2026-12-03'))).toBe('2026-11-26');
  });

  it('never starts before the backfill start', () => {
    expect(exchangeRatesSyncStart(date('2010-01-03'))).toBe('2010-01-01');
  });
});

describe('buildExchangeRateRows', () => {
  const rates = parseBoiExchangeRatesCsv(FIXTURE);

  it('pivots one row per date, oldest first, and drops today', () => {
    const rows = buildExchangeRateRows(rates, date('2026-12-08'));
    expect(rows.map(r => r.exchangeDate)).toEqual(['2026-12-04', '2026-12-07']);
    expect(rows[0]).toEqual({
      exchangeDate: '2026-12-04',
      usd: 3.291,
      eur: 3.5587,
      gbp: 4.2617,
      cad: 2.3073,
      jpy: 0.020_436,
      aud: 2.1674,
      sek: 0.3162,
    });
  });

  it('keeps every past date', () => {
    expect(buildExchangeRateRows(rates, date('2026-12-09'))).toHaveLength(3);
  });

  it('rounds JPY to the 6-decimal column, without floating-point noise', () => {
    const [jpy] = buildExchangeRateRows(
      [{ date: date('2025-07-01'), currency: 'JPY', rate: 1.8735 / 100 }],
      date('2026-01-01'),
    );
    expect(jpy.jpy).toBe(0.018_735);
  });

  it('returns no rows for no rates', () => {
    expect(buildExchangeRateRows([], date('2026-12-08'))).toEqual([]);
  });
});

describe('planExchangeRateWrites', () => {
  it('inserts new dates', () => {
    const rows = [row('2026-12-04', { usd: 3.291 })];
    expect(planExchangeRateWrites(rows, [])).toEqual({ writes: rows, conflicts: [] });
  });

  it('writes nothing for rows already stored with the same values', () => {
    const rows = [row('2026-12-04', { usd: 3.291, jpy: 0.020_436 })];
    expect(
      planExchangeRateWrites(rows, [stored('2026-12-04', { usd: '3.291', jpy: '0.020436' })]),
    ).toEqual({ writes: [], conflicts: [] });
  });

  it('fills NULL columns of a stored row', () => {
    const rows = [row('2026-12-04', { usd: 3.291, sek: 0.3162 })];
    expect(planExchangeRateWrites(rows, [stored('2026-12-04', { usd: '3.291' })])).toEqual({
      writes: rows,
      conflicts: [],
    });
  });

  it('keeps and reports a stored value that differs', () => {
    const rows = [row('2026-12-04', { usd: 3.291, eur: 3.5587 })];
    const result = planExchangeRateWrites(rows, [
      stored('2026-12-04', { usd: '3.300', eur: '3.5587' }),
    ]);
    expect(result.writes).toEqual([]);
    expect(result.conflicts).toEqual([
      { date: '2026-12-04', column: 'usd', stored: 3.3, fetched: 3.291 },
    ]);
  });

  it('ignores a currency BOI did not return for a stored date', () => {
    const rows = [row('2026-12-04', { usd: 3.291 })];
    expect(
      planExchangeRateWrites(rows, [stored('2026-12-04', { usd: '3.291', eur: '3.5587' })]),
    ).toEqual({ writes: [], conflicts: [] });
  });
});
