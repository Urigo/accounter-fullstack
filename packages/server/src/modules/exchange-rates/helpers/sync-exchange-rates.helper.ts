import { addDaysToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  normalizeDecimal,
  type BoiExchangeRate,
} from '../../app-providers/boi-exchange-rates-client.js';

/**
 * The first date a full sync fetches: before BOI's oldest series (USD, from 1948-05-15), so the
 * whole history of every currency is stored.
 */
export const EXCHANGE_RATES_BACKFILL_START = '1948-01-01' as TimelessDateString;

/**
 * How many days before the latest stored date an incremental sync re-fetches, so a rate BOI
 * published late, or a currency missing from a stored date, is still picked up.
 */
export const EXCHANGE_RATES_OVERLAP_DAYS = 7;

/** The source of the rates the sync writes, in `fiat_exchange_rates.source` */
export const BOI_SOURCE = 'BOI';

/** A rate to write: ILS per one unit of `currency`, as an exact decimal string */
export type FiatExchangeRateRow = {
  exchangeDate: TimelessDateString;
  currency: string;
  rate: string;
  sourceSeries: string;
  unitMult: number;
};

/** A stored rate as pg returns it: numerics are strings */
export type StoredFiatExchangeRate = {
  exchange_date: TimelessDateString;
  currency: string;
  rate: string;
  source: string;
};

/** A stored rate the sync replaced with BOI's; the database also keeps it in the revisions table */
export type ExchangeRateRevision = {
  date: TimelessDateString;
  currency: string;
  previousRate: string;
  previousSource: string;
  rate: string;
};

/**
 * First date to fetch: the full-history start when no BOI rate is stored yet (a fresh database, or
 * one whose rates were all copied from the old table), else an overlap before the latest BOI date.
 */
export function exchangeRatesSyncStart(
  latestBoiDate: TimelessDateString | null,
): TimelessDateString {
  if (!latestBoiDate) {
    return EXCHANGE_RATES_BACKFILL_START;
  }
  const start = addDaysToTimelessDate(latestBoiDate, -EXCHANGE_RATES_OVERLAP_DAYS);
  return start < EXCHANGE_RATES_BACKFILL_START ? EXCHANGE_RATES_BACKFILL_START : start;
}

/**
 * One row per date and currency, oldest first. Rates of `today` (Israel's calendar day) and later
 * are dropped: today's rate can still change.
 */
export function buildExchangeRateRows(
  rates: readonly BoiExchangeRate[],
  today: TimelessDateString,
): FiatExchangeRateRow[] {
  const rows = new Map<string, FiatExchangeRateRow>();
  for (const { date, currency, rate, series, unitMult } of rates) {
    if (date >= today) {
      continue;
    }
    rows.set(`${date}|${currency}`, {
      exchangeDate: date,
      currency,
      rate: normalizeDecimal(rate),
      sourceSeries: series,
      unitMult,
    });
  }
  return [...rows.values()].sort((a, b) =>
    a.exchangeDate === b.exchangeDate
      ? a.currency.localeCompare(b.currency)
      : a.exchangeDate < b.exchangeDate
        ? -1
        : 1,
  );
}

/**
 * Decides what a sync writes, given the rates already stored for the fetched dates:
 * - a new date or currency is inserted;
 * - a stored rate that differs from BOI's is replaced and reported as a revision. The previous value
 *   is not lost: a trigger keeps it in `fiat_exchange_rate_revisions`;
 * - a stored rate of another source (copied from the old table, uploaded) that BOI's matches is
 *   relabelled as BOI's, so the source tells which rates BOI confirmed;
 * - a stored BOI rate that matches is left alone.
 */
export function planExchangeRateWrites(
  rows: readonly FiatExchangeRateRow[],
  stored: readonly StoredFiatExchangeRate[],
): {
  writes: FiatExchangeRateRow[];
  inserted: number;
  confirmed: number;
  revisions: ExchangeRateRevision[];
} {
  const storedByKey = new Map(stored.map(row => [`${row.exchange_date}|${row.currency}`, row]));
  const writes: FiatExchangeRateRow[] = [];
  const revisions: ExchangeRateRevision[] = [];
  let inserted = 0;
  let confirmed = 0;
  for (const row of rows) {
    const existing = storedByKey.get(`${row.exchangeDate}|${row.currency}`);
    if (!existing) {
      inserted++;
      writes.push(row);
    } else if (normalizeDecimal(String(existing.rate)) !== row.rate) {
      revisions.push({
        date: row.exchangeDate,
        currency: row.currency,
        previousRate: normalizeDecimal(String(existing.rate)),
        previousSource: existing.source,
        rate: row.rate,
      });
      writes.push(row);
    } else if (existing.source !== BOI_SOURCE) {
      confirmed++;
      writes.push(row);
    }
  }
  return { writes, inserted, confirmed, revisions };
}
