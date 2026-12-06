import type { Injector } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import { endOfTimelessYear, startOfTimelessYear } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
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
 * Adds each record's revenue in the default foreign currency (USD), converted with the stored
 * exchange rates on or before the record's date. A record whose currency has no rate for its date
 * counts as 0 in that currency (and is logged), as it did before, but never affects the local
 * amounts.
 */
export async function withDefaultForeignAmounts<T extends AnnualRevenueRecord>(
  injector: Injector,
  records: readonly T[],
  foreignCurrency: Currency = Currency.Usd,
): Promise<Array<T & { amountDefaultForeign: number }>> {
  const exchangeProvider = injector.get(ExchangeProvider);
  const { defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();

  return Promise.all(
    records.map(async record => {
      // a record in the local currency has no foreign amount: convert the local one
      const isLocal = record.currency === defaultLocalCurrency;
      const amount = isLocal ? record.amountLocal : record.amountOriginal;
      const fromCurrency = isLocal ? defaultLocalCurrency : record.currency;
      let amountDefaultForeign = 0;
      if (amount) {
        try {
          const rate = await exchangeProvider.getExchangeRates(
            fromCurrency,
            foreignCurrency,
            record.date,
          );
          amountDefaultForeign = amount * rate;
        } catch (error) {
          console.warn(
            `Annual revenue: no ${fromCurrency} to ${foreignCurrency} rate for ${record.date} (ledger record ${record.id}), counted as 0: ${error}`,
          );
        }
      }
      return { ...record, amountDefaultForeign };
    }),
  );
}
