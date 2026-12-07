import type { Injector } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import { endOfTimelessYear, startOfTimelessYear } from '../../../shared/helpers/index.js';
import {
  ExchangeRateNotAvailableError,
  isCryptoCurrency,
} from '../../exchange-rates/helpers/exchange.helper.js';
import { CryptoExchangeProvider } from '../../exchange-rates/providers/crypto-exchange.provider.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { AnnualRevenueReportProvider } from '../providers/annual-revenue-report.provider.js';
import type { AnnualRevenueRecord } from './annual-revenue.helper.js';
import { REVENUE_SORT_CODES } from './profit-and-loss.helper.js';

/**
 * The year's revenue as ledger records in the local currency, each with its customer (when it has
 * a single one) and the customer's country. It is the same record set, filter and sign convention
 * as the Profit & Loss "Revenue" line, so the amounts add up to it exactly (see
 * `REVENUE_SORT_CODES`). Records with no attributable customer are kept, with a null
 * `businessId` and `country`.
 *
 * Only the query is scoped to `ownerId`, which is the caller's to authorise (the read scope).
 * The year is not validated here.
 */
export async function getAnnualRevenueRecords(
  injector: Injector,
  { ownerId, year }: { ownerId: string; year: number },
): Promise<AnnualRevenueRecord[]> {
  const rows = await injector.get(AnnualRevenueReportProvider).getNormalizedRevenueRecords({
    revenueSortCodes: [...REVENUE_SORT_CODES],
    ownerId,
    fromDate: startOfTimelessYear(year),
    toDate: endOfTimelessYear(year),
  });

  return rows.map(row => ({
    id: row.id ?? '',
    chargeId: row.charge_id!,
    businessId: row.business_id ?? null,
    country: row.business_id ? (row.country ?? null) : null,
    amountLocal: row.amount_local ? parseFloat(row.amount_local) : 0,
    amountOriginal: row.amount_foreign ? parseFloat(row.amount_foreign) : 0,
    currency: row.currency as Currency,
    date: row.date!,
    description: row.description ?? null,
    reference: row.reference ?? null,
  }));
}

/**
 * Adds each record's revenue in the default foreign currency (USD unless told otherwise).
 *
 * `localCurrency` is the owner's local currency, passed in so the result does not depend on the
 * session's tenant. Fiat goes through `ExchangeProvider` (stored rates on or before the record's
 * date), whose internal pivot currency is still read from the session's admin context. Crypto
 * (USDC, GRT, ETH) only reads the latest stored rate against USD on or before the date, and never
 * fetches or stores a rate, since a report must not write. A record with no rate counts as 0 in
 * the foreign currency (`ExchangeRateNotAvailableError`), never affects the local amounts, and is
 * reported in one warning per call. Any other error propagates.
 */
export async function withDefaultForeignAmounts<T extends AnnualRevenueRecord>(
  injector: Injector,
  records: readonly T[],
  {
    localCurrency,
    foreignCurrency = Currency.Usd,
  }: { localCurrency: Currency; foreignCurrency?: Currency },
): Promise<Array<T & { amountDefaultForeign: number }>> {
  const exchangeProvider = injector.get(ExchangeProvider);
  const cryptoProvider = injector.get(CryptoExchangeProvider);
  const missingRates = new Map<string, number>();

  const converted = await Promise.all(
    records.map(async record => {
      // a record in the local currency has no foreign amount: convert the local one
      const isLocal = record.currency === localCurrency;
      const amount = isLocal ? record.amountLocal : record.amountOriginal;
      const fromCurrency = isLocal ? localCurrency : record.currency;
      let amountDefaultForeign = 0;
      if (amount) {
        try {
          if (isCryptoCurrency(fromCurrency)) {
            const usdRate = await cryptoProvider.getStoredUsdRateLoader.load({
              coin: fromCurrency,
              date: record.date,
            });
            if (usdRate == null) {
              throw new ExchangeRateNotAvailableError(
                `No stored ${fromCurrency} rate on or before ${record.date}`,
              );
            }
            const toForeign =
              foreignCurrency === Currency.Usd
                ? 1
                : await exchangeProvider.getExchangeRates(
                    Currency.Usd,
                    foreignCurrency,
                    record.date,
                  );
            amountDefaultForeign = amount * usdRate * toForeign;
          } else {
            const rate = await exchangeProvider.getExchangeRates(
              fromCurrency,
              foreignCurrency,
              record.date,
            );
            amountDefaultForeign = amount * rate;
          }
        } catch (error) {
          // only a missing rate counts as 0, anything else (a failed query, a forbidden tenant, a
          // bug) must fail the report rather than show plausible but wrong totals
          if (!(error instanceof ExchangeRateNotAvailableError)) {
            throw error;
          }
          const key = `${fromCurrency} on ${record.date}`;
          missingRates.set(key, (missingRates.get(key) ?? 0) + 1);
        }
      }
      return { ...record, amountDefaultForeign };
    }),
  );

  if (missingRates.size > 0) {
    const total = Array.from(missingRates.values()).reduce((sum, count) => sum + count, 0);
    const sample = Array.from(missingRates.keys()).slice(0, 5).join(', ');
    console.warn(
      `Annual revenue: no ${foreignCurrency} rate for ${total} record(s), counted as 0 in ${foreignCurrency} (${missingRates.size} currency and date pair(s), e.g. ${sample})`,
    );
  }

  return converted;
}
