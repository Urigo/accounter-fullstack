import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { TENANT_TIMEZONE } from '../../../shared/constants.js';
import { instantToTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { EodhdAuthError } from '../../app-providers/eodhd-client.js';
import { heldPeriods, type DateRange } from '../helpers/security-eod-prices.helper.js';
import { ForeignSecuritiesProvider } from './foreign-securities.provider.js';
import { SecurityBusinessesProvider } from './security-businesses.provider.js';
import {
  SecurityEodPricesSyncProvider,
  type EodTarget,
  type StoredEodPrice,
} from './security-eod-prices-sync.provider.js';

/**
 * The most provider requests one GraphQL operation may make on a miss. A page listing a portfolio
 * on a date the sync has not reached yet costs a search and a price request per security; the
 * rest waits for the daily sync.
 */
const MAX_REQUESTS_PER_OPERATION = 20;

export type SecurityEodPriceKey = { securityBusinessId: string; date: TimelessDateString };

/**
 * A security's day-end price on a date from EODHD, for the request's tenant: read from the stored
 * prices first, and on a miss fetched from EODHD and stored, like the crypto exchange rates.
 *
 * Only a date the tenant held the security on is fetched; any other date is answered from what
 * is stored (what another holder's dates brought in) or not at all. The prices themselves are
 * global, so what one tenant's request stores serves every tenant.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SecurityEodPricesProvider {
  constructor(
    private securityBusinesses: SecurityBusinessesProvider,
    private foreignSecurities: ForeignSecuritiesProvider,
    private sync: SecurityEodPricesSyncProvider,
  ) {}

  public eodPriceLoader = new DataLoader<SecurityEodPriceKey, StoredEodPrice | null, string>(
    keys => this.batchEodPrices(keys),
    { cacheKeyFn: key => `${key.securityBusinessId}|${key.date}` },
  );

  private async batchEodPrices(
    keys: readonly SecurityEodPriceKey[],
  ): Promise<Array<StoredEodPrice | null>> {
    const businessIds = [...new Set(keys.map(key => key.securityBusinessId))];
    const [businesses, executions] = await Promise.all([
      this.securityBusinesses.getSecurityBusinessByIdLoader.loadMany(businessIds),
      this.foreignSecurities.executionsBySecurityBusinessIdLoader.loadMany(businessIds),
    ]);
    const today = instantToTimelessDate(new Date(), TENANT_TIMEZONE);
    const yesterday = addDaysToTimelessDate(today, -1);

    // Per security: what picks its listing, and the asked dates it was held on
    const securities = new Map<string, EodTarget>();
    for (const [index, id] of businessIds.entries()) {
      const business = businesses[index];
      if (!business || business instanceof Error) {
        continue;
      }
      const securityExecutions = executions[index];
      const held =
        securityExecutions && !(securityExecutions instanceof Error)
          ? heldPeriods(
              securityExecutions.map(execution => ({
                trade_date: execution.trade_date,
                trade_type: execution.trade_type,
                nv: execution.nv,
              })),
              yesterday,
            )
          : [];
      const askedHeld: DateRange[] = keys
        .filter(key => key.securityBusinessId === id)
        .filter(key => held.some(range => isWithin(key.date, range)))
        .map(key => ({ from: key.date, to: key.date }));
      securities.set(id, {
        isin: business.isin,
        currency: business.currency_code,
        bankSymbol: business.symbol,
        held: askedHeld,
      });
    }

    // Fetch what is missing for the held dates, then read everything from the store
    const toFetch = [...securities.values()].filter(target => target.held.length > 0);
    if (toFetch.length > 0 && this.sync.isConfigured) {
      try {
        await this.sync.ensurePrices(toFetch, {
          today,
          maxRequests: MAX_REQUESTS_PER_OPERATION,
        });
      } catch (error) {
        // A provider failure must not fail the page: what is stored is still served
        console.error(
          error instanceof EodhdAuthError
            ? 'EODHD refused the request; check EODHD_API_TOKEN'
            : 'Fetching EODHD prices failed',
          error,
        );
      }
    }

    const listings = await this.sync.getListings(
      [...securities.values()].map(target => ({ isin: target.isin, currency: target.currency })),
    );
    const symbolOf = (id: string): string | null => {
      const target = securities.get(id);
      if (!target) {
        return null;
      }
      return (
        listings.get(`${target.isin}|${target.currency?.trim().toUpperCase() ?? ''}`)?.symbol ??
        null
      );
    };

    const asked = keys.map(key => ({ key, symbol: symbolOf(key.securityBusinessId) }));
    const priced = asked.filter(
      (entry): entry is { key: SecurityEodPriceKey; symbol: string } => entry.symbol !== null,
    );
    const prices = await this.sync.getLatestPrices(
      priced.map(({ key, symbol }) => ({ symbol, date: key.date })),
    );
    const byKey = new Map(
      priced.map(({ key }, index) => [`${key.securityBusinessId}|${key.date}`, prices[index]]),
    );
    return keys.map(key => byKey.get(`${key.securityBusinessId}|${key.date}`) ?? null);
  }
}

function isWithin(date: TimelessDateString, range: DateRange): boolean {
  return compareTimelessDates(range.from, date) <= 0 && compareTimelessDates(date, range.to) <= 0;
}
