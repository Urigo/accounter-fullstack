import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { maxTimelessDate, minTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type {
  IGetFiatExchangeRatesByDatesQuery,
  IGetMissingFiatExchangeRatesQuery,
} from '../types.js';

const getFiatExchangeRatesByDates = sql<IGetFiatExchangeRatesByDatesQuery>`
    SELECT exchange_date, currency, rate
    FROM accounter_schema.fiat_exchange_rates
    WHERE
      exchange_date <= to_date($toDate, 'YYYY-MM-DD')
      -- From the latest rate on or before the earliest date asked for. When there is none,
      -- from the first rate stored: a NULL bound would return no rows for the whole batch.
      AND exchange_date >= COALESCE(
        (
          SELECT max(exchange_date) FROM accounter_schema.fiat_exchange_rates
          WHERE exchange_date <= to_date($fromDate, 'YYYY-MM-DD')
        ),
        '-infinity'::date
      )
    ORDER BY exchange_date DESC;
  `;

// Days with at least one stored rate, against each currency whose stored history covers that day
const getMissingFiatExchangeRates = sql<IGetMissingFiatExchangeRatesQuery>`
    WITH days AS (
      SELECT DISTINCT exchange_date
      FROM accounter_schema.fiat_exchange_rates
      WHERE exchange_date BETWEEN to_date($fromDate, 'YYYY-MM-DD') AND to_date($toDate, 'YYYY-MM-DD')
    ),
    spans AS (
      SELECT currency, min(exchange_date) AS first_date, max(exchange_date) AS last_date
      FROM accounter_schema.fiat_exchange_rates
      GROUP BY currency
    )
    SELECT days.exchange_date, spans.currency
    FROM days
    JOIN spans ON days.exchange_date BETWEEN spans.first_date AND spans.last_date
    WHERE NOT EXISTS (
      SELECT 1 FROM accounter_schema.fiat_exchange_rates stored
      WHERE stored.exchange_date = days.exchange_date AND stored.currency = spans.currency
    )
    ORDER BY days.exchange_date, spans.currency;
  `;

/** The fiat rates of one stored date: ILS per one unit, by currency code (`USD`, `CHF`...) */
export type FiatExchangeRates = {
  exchange_date: TimelessDateString;
  rates: ReadonlyMap<string, number>;
};

/**
 * Fiat rates (ILS per unit) from the global `fiat_exchange_rates` table. Operation scope keeps
 * loaded rates per request only, so rates the scheduled BOI sync (which runs outside DI) writes
 * are visible to the next request without any cache invalidation.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class FiatExchangeProvider {
  constructor(private dbProvider: DBProvider) {}

  private async batchExchangeRatesByDates(
    dates: readonly TimelessDateString[],
  ): Promise<(FiatExchangeRates | null)[]> {
    const fromDate = minTimelessDate(...dates)!;
    const toDate = maxTimelessDate(...dates)!;
    const rows = await getFiatExchangeRatesByDates.run({ fromDate, toDate }, this.dbProvider);

    // Newest first, as the query orders them
    const storedDates: FiatExchangeRates[] = [];
    for (const row of rows) {
      const date = row.exchange_date as TimelessDateString;
      let current = storedDates.at(-1);
      if (current?.exchange_date !== date) {
        current = { exchange_date: date, rates: new Map() };
        storedDates.push(current);
      }
      (current.rates as Map<string, number>).set(row.currency, Number(row.rate));
    }

    // The rates of the latest stored date on or before each date, or null when none are stored that
    // early (a new business has transactions before any rate is loaded).
    const results = dates.map(
      date => storedDates.find(stored => stored.exchange_date <= date) ?? null,
    );
    // DataLoader keeps what a batch resolves to. A date with no rates yet is not kept, so rates
    // loaded for it later in the same request (an upload) are found.
    for (const [index, result] of results.entries()) {
      if (!result) {
        this.getExchangeRatesByDatesLoader.clear(dates[index]!);
      }
    }
    return results;
  }

  public getExchangeRatesByDatesLoader = new DataLoader((keys: readonly TimelessDateString[]) =>
    this.batchExchangeRatesByDates(keys),
  );

  /**
   * Rates missing between two dates: on each day some rate is stored for, every currency whose
   * stored history spans that day but has no rate on it. A day no currency has a rate for (BOI does
   * not publish on weekends and holidays) is not reported.
   */
  public async getMissingRates(fromDate: TimelessDateString, toDate: TimelessDateString) {
    const rows = await getMissingFiatExchangeRates.run({ fromDate, toDate }, this.dbProvider);
    return rows.map(row => ({
      date: row.exchange_date as TimelessDateString,
      currency: row.currency!,
    }));
  }

  public clearCache() {
    this.getExchangeRatesByDatesLoader.clearAll();
  }
}
