import { addDaysToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  BoiCurrency,
  BoiExchangeRate,
} from '../../app-providers/boi-exchange-rates-client.js';

/** The first date a sync into an empty table fetches; the legacy scraper used the same bound */
export const EXCHANGE_RATES_BACKFILL_START = '2010-01-01' as TimelessDateString;

/**
 * How many days before the latest stored date an incremental sync re-fetches, so a rate BOI
 * published late, or a currency missing from a stored row, is still picked up.
 */
export const EXCHANGE_RATES_OVERLAP_DAYS = 7;

export type ExchangeRateColumn = 'usd' | 'eur' | 'gbp' | 'cad' | 'jpy' | 'aud' | 'sek';

/** Each currency's column in `accounter_schema.exchange_rates` and its numeric scale there */
export const EXCHANGE_RATE_COLUMNS: Record<
  BoiCurrency,
  { column: ExchangeRateColumn; scale: number }
> = {
  USD: { column: 'usd', scale: 3 },
  EUR: { column: 'eur', scale: 4 },
  GBP: { column: 'gbp', scale: 4 },
  CAD: { column: 'cad', scale: 4 },
  JPY: { column: 'jpy', scale: 6 },
  AUD: { column: 'aud', scale: 4 },
  SEK: { column: 'sek', scale: 4 },
};

const COLUMNS = Object.values(EXCHANGE_RATE_COLUMNS).map(({ column }) => column);

export type ExchangeRateRow = { exchangeDate: TimelessDateString } & Record<
  ExchangeRateColumn,
  number | null
>;

/** A stored row as pg returns it: numerics are strings */
export type StoredExchangeRateRow = { exchange_date: TimelessDateString } & Record<
  ExchangeRateColumn,
  string | number | null
>;

export type ExchangeRateConflict = {
  date: TimelessDateString;
  column: ExchangeRateColumn;
  stored: number;
  fetched: number;
};

/** First date to fetch: the backfill start on an empty table, else an overlap before the latest */
export function exchangeRatesSyncStart(
  latestStoredDate: TimelessDateString | null,
): TimelessDateString {
  if (!latestStoredDate) {
    return EXCHANGE_RATES_BACKFILL_START;
  }
  const start = addDaysToTimelessDate(latestStoredDate, -EXCHANGE_RATES_OVERLAP_DAYS);
  return start < EXCHANGE_RATES_BACKFILL_START ? EXCHANGE_RATES_BACKFILL_START : start;
}

/** Rounds to the column's scale, as Postgres would on insert, so stored and fetched values compare */
function roundToScale(value: number, scale: number): number {
  return Number(value.toFixed(scale));
}

/**
 * Pivots BOI rates into one row per date, oldest first, rounded to each column's scale. Rates of
 * `today` (Israel's calendar day) and later are dropped: today's rate can still change.
 */
export function buildExchangeRateRows(
  rates: readonly BoiExchangeRate[],
  today: TimelessDateString,
): ExchangeRateRow[] {
  const rows = new Map<TimelessDateString, ExchangeRateRow>();
  for (const { date, currency, rate } of rates) {
    if (date >= today) {
      continue;
    }
    let row = rows.get(date);
    if (!row) {
      row = {
        exchangeDate: date,
        ...(Object.fromEntries(COLUMNS.map(column => [column, null])) as Record<
          ExchangeRateColumn,
          null
        >),
      };
      rows.set(date, row);
    }
    const { column, scale } = EXCHANGE_RATE_COLUMNS[currency];
    row[column] = roundToScale(rate, scale);
  }
  return [...rows.values()].sort((a, b) => (a.exchangeDate < b.exchangeDate ? -1 : 1));
}

/**
 * Decides what a sync writes, given the rows already stored for the fetched dates:
 * - a new date is inserted;
 * - a stored row gets its NULL columns filled (e.g. after a currency is added);
 * - a stored value that differs from BOI's is kept and reported as a conflict. Rates are loaded
 *   only from BOI, which does not revise published representative rates, so a difference means a
 *   manual correction (or a bad row) that a person should look at, not something to overwrite.
 */
export function planExchangeRateWrites(
  rows: readonly ExchangeRateRow[],
  stored: readonly StoredExchangeRateRow[],
): { writes: ExchangeRateRow[]; conflicts: ExchangeRateConflict[] } {
  const storedByDate = new Map(stored.map(row => [row.exchange_date, row]));
  const writes: ExchangeRateRow[] = [];
  const conflicts: ExchangeRateConflict[] = [];
  for (const row of rows) {
    const existing = storedByDate.get(row.exchangeDate);
    if (!existing) {
      writes.push(row);
      continue;
    }
    let fills = false;
    for (const column of COLUMNS) {
      const fetched = row[column];
      if (fetched == null) {
        continue;
      }
      const storedValue = existing[column];
      if (storedValue == null) {
        fills = true;
      } else if (Number(storedValue) !== fetched) {
        conflicts.push({
          date: row.exchangeDate,
          column,
          stored: Number(storedValue),
          fetched,
        });
      }
    }
    if (fills) {
      writes.push(row);
    }
  }
  return { writes, conflicts };
}
