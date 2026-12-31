import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { maxTimelessDate, minTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type { IGetExchangeRatesByDatesQuery, IGetExchangeRatesByDatesResult } from '../types.js';

const getExchangeRatesByDates = sql<IGetExchangeRatesByDatesQuery>`
    SELECT *
    FROM accounter_schema.exchange_rates
    WHERE
      exchange_date <= to_date($toDate, 'YYYY-MM-DD')
      -- From the latest rate on or before the earliest date asked for. When there is none,
      -- from the first rate stored: a NULL bound would return no rows for the whole batch.
      AND exchange_date >= COALESCE(
        (
          SELECT exchange_date FROM accounter_schema.exchange_rates
          WHERE exchange_date <= to_date($fromDate, 'YYYY-MM-DD')
          ORDER BY exchange_date DESC LIMIT 1
        ),
        '-infinity'::date
      )
    ORDER BY exchange_date DESC;
  `;

/**
 * Fiat rates (ILS per unit) from the global `exchange_rates` table. Operation scope keeps loaded
 * rates per request only, so rates the scheduled BOI sync (which runs outside DI) writes are
 * visible to the next request without any cache invalidation.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class FiatExchangeProvider {
  constructor(private dbProvider: DBProvider) {}

  private async batchExchangeRatesByDates(dates: readonly TimelessDateString[]) {
    const fromDate = minTimelessDate(...dates)!;
    const toDate = maxTimelessDate(...dates)!;
    const rates = await getExchangeRatesByDates.run(
      {
        fromDate,
        toDate,
      },
      this.dbProvider,
    );
    // The latest rates on or before each date, or null when none are stored that early (a new
    // business has transactions before any rate is loaded).
    const results = dates.map(date =>
      rates
        .filter(rate => rate.exchange_date! <= date)
        .reduce<IGetExchangeRatesByDatesResult | null>(
          (prev, curr) =>
            prev && (prev.exchange_date ?? '') > (curr.exchange_date ?? '') ? prev : curr,
          null,
        ),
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

  public clearCache() {
    this.getExchangeRatesByDatesLoader.clearAll();
  }
}
