import DataLoader from 'dataloader';
import { Inject, Injectable, Optional, Scope } from 'graphql-modules';
import { TENANT_TIMEZONE } from '../../../shared/constants.js';
import { isReadOnlyAuth } from '../../../shared/helpers/read-only-role.js';
import { instantToTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
} from '../../../shared/helpers/timeless-date.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment, TimelessDateString } from '../../../shared/types/index.js';
import { EodhdAuthError } from '../../app-providers/eodhd-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { heldPeriods, type DateRange } from '../helpers/security-eod-prices.helper.js';
import { ForeignSecuritiesProvider } from './foreign-securities.provider.js';
import { SecurityBusinessesProvider } from './security-businesses.provider.js';
import {
  SecurityEodPricesSyncProvider,
  type EodPricesSyncResult,
  type EodTarget,
  type StoredEodPrice,
} from './security-eod-prices-sync.provider.js';

/**
 * The most provider requests one GraphQL operation may make on a miss: a security bought since the
 * last sync costs a search and a price request. The rest waits for the daily sync.
 */
export const EOD_MAX_REQUESTS_PER_OPERATION = 5;

/**
 * How long one operation may wait on the provider in all. The operation holds its database
 * connection (in a transaction) meanwhile, so this stays a few seconds: after it, what is stored
 * is served and the requests not sent are left to the daily sync.
 */
export const EOD_OPERATION_DEADLINE_MS = 5000;

/**
 * Request-time provider requests spent today (UTC) by this process, against
 * `EODHD_ON_DEMAND_MAX_REQUESTS`: the scheduled sync gets the rest of the plan's quota.
 */
const onDemandSpent = { day: '', requests: 0 };

function onDemandRemaining(limit: number, now: Date): number {
  const day = now.toISOString().slice(0, 10);
  if (onDemandSpent.day !== day) {
    onDemandSpent.day = day;
    onDemandSpent.requests = 0;
  }
  return Math.max(0, limit - onDemandSpent.requests);
}

/** Resets the day's request-time spending: for tests */
export function resetEodOnDemandSpending(): void {
  onDemandSpent.day = '';
  onDemandSpent.requests = 0;
}

export type SecurityEodPriceKey = { securityBusinessId: string; date: TimelessDateString };

/** A stored close, as the answer to "the last close on or before a date" */
export type LoadedEodPrice = StoredEodPrice & {
  /**
   * Whether the provider was asked for the listing's closes up to the asked date. When not (the
   * date was not held, or the fetch is still to come), this is only the last close stored, and a
   * later one on or before the date may exist.
   */
  fetchedThroughDate: boolean;
};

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
    @Inject(ENVIRONMENT) private env: Pick<Environment, 'eodhd'>,
    // Optional: absent when the provider is built directly (tests).
    @Optional() private authContextProvider?: AuthContextProvider,
  ) {}

  public eodPriceLoader = new DataLoader<SecurityEodPriceKey, LoadedEodPrice | null, string>(
    keys => this.batchEodPrices(keys),
    { cacheKeyFn: key => `${key.securityBusinessId}|${key.date}` },
  );

  private async batchEodPrices(
    keys: readonly SecurityEodPriceKey[],
  ): Promise<Array<LoadedEodPrice | null>> {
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
    // A read-only member is answered from what is stored. The fetch calls the price service and
    // stores what it answers through the shared pool, which the member's read-only transaction
    // does not cover, so it is skipped here.
    const toFetch = [...securities.values()].filter(target => target.held.length > 0);
    if (toFetch.length > 0 && !(await this.callerIsReadOnly())) {
      await this.fetchMissing(toFetch, today);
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
    const fetchedRanges = await this.sync.getFetchedRanges([
      ...new Set(priced.map(({ symbol }) => symbol)),
    ]);
    const byKey = new Map(
      priced.map(({ key, symbol }, index) => {
        const price = prices[index];
        return [
          `${key.securityBusinessId}|${key.date}`,
          price
            ? {
                ...price,
                fetchedThroughDate: (fetchedRanges.get(symbol) ?? []).some(range =>
                  isWithin(key.date, range),
                ),
              }
            : null,
        ];
      }),
    );
    return keys.map(key => byKey.get(`${key.securityBusinessId}|${key.date}`) ?? null);
  }

  /**
   * Asks the provider for the missing held dates, within this operation's share of the day's
   * request-time budget and its deadline. Never throws: a provider failure leaves the stored
   * prices to be served, and is logged.
   */
  private async callerIsReadOnly(): Promise<boolean> {
    return isReadOnlyAuth(await this.authContextProvider?.getAuthContext());
  }

  private async fetchMissing(targets: EodTarget[], today: TimelessDateString): Promise<void> {
    if (!this.sync.isConfigured) {
      return;
    }
    const maxRequests = Math.min(
      EOD_MAX_REQUESTS_PER_OPERATION,
      onDemandRemaining(this.env.eodhd.maxOnDemandRequestsPerDay, new Date()),
    );
    if (maxRequests <= 0) {
      return;
    }
    try {
      const result = await this.sync.ensurePricesUnlessBusy(targets, {
        today,
        maxRequests,
        signal: AbortSignal.timeout(EOD_OPERATION_DEADLINE_MS),
      });
      if (result) {
        onDemandSpent.requests += result.listingsLookedUp + result.priceRequests;
        logFetch(result);
      }
    } catch (error) {
      // Only a refused token reaches here; the page is still served from what is stored
      console.error(
        error instanceof EodhdAuthError
          ? 'EODHD refused the request; check EODHD_API_TOKEN'
          : 'Fetching EODHD prices failed',
        error,
      );
    }
  }
}

function logFetch(result: EodPricesSyncResult): void {
  if (result.stoppedBy && result.stoppedBy !== 'BUDGET') {
    console.warn(
      `EODHD request-time fetch stopped (${result.stoppedBy}); ${result.pendingRequests} requests left to the daily sync`,
    );
  }
  for (const failure of result.failures) {
    console.warn(`EODHD request-time fetch failed for ${failure.symbol}: ${failure.message}`);
  }
}

function isWithin(date: TimelessDateString, range: DateRange): boolean {
  return compareTimelessDates(range.from, date) <= 0 && compareTimelessDates(date, range.to) <= 0;
}
