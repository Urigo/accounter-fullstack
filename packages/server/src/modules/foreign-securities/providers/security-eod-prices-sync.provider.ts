import { Injectable, Scope } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type {
  IDeleteExpiredEodFetchedRangesQuery,
  IGetEodFetchedRangesQuery,
  IGetEodHoldingExecutionsQuery,
  IGetEodHoldingExecutionsResult,
  IGetEodListingsQuery,
  IGetLatestEodPricesQuery,
  IInsertEodFetchedRangeQuery,
  IReleaseEodSyncLockQuery,
  ITryEodSyncLockQuery,
  IUpsertEodListingQuery,
  IUpsertEodPricesQuery,
  IWidenEodSyncReadScopeQuery,
} from '../__generated__/security-eod-prices-sync.types.js';
import { TENANT_TIMEZONE } from '../../../shared/constants.js';
import { instantToTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { addDaysToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import {
  EODHD_PROVIDER,
  EodhdAuthError,
  EodhdClient,
  EodhdQuotaError,
  EodhdUnavailableError,
} from '../../app-providers/eodhd-client.js';
import { holdConnection } from '../../app-providers/hold-connection.js';
import {
  chooseEodListing,
  closesStartLate,
  EOD_MISSING_LISTING_RETRY_DAYS,
  fetchedRangesToRecord,
  heldPeriods,
  mergeRanges,
  planEodRequests,
  type DateRange,
  type HoldingExecution,
} from '../helpers/security-eod-prices.helper.js';

/**
 * A session-level lock, so two server instances never spend the provider's quota on the same
 * requests. Held on its own connection for the length of a run, outside any transaction: a run
 * spends most of its time waiting on HTTP.
 */
const tryEodSyncLock = sql<ITryEodSyncLockQuery>`
  SELECT pg_try_advisory_lock(hashtext('accounter.security_eod_prices_sync')) AS locked;
`;

const releaseEodSyncLock = sql<IReleaseEodSyncLockQuery>`
  SELECT pg_advisory_unlock(hashtext('accounter.security_eod_prices_sync')) AS released;
`;

/**
 * Widens the read scope of the current transaction to every tenant, the way the super-admin tenant
 * list does (`AdminTenantsProvider`): every tenant has a membership or an invitation, and neither
 * table has row level security. `app.current_business_id` stays unset, so a write to a tenant
 * table would fail: the transaction that runs this is READ ONLY as well.
 */
const widenEodSyncReadScope = sql<IWidenEodSyncReadScopeQuery>`
  SELECT set_config(
    'app.current_business_scope',
    COALESCE(array_agg(DISTINCT tenant.business_id)::text, '{}'),
    true
  ) AS scope
  FROM (
    SELECT business_id FROM accounter_schema.business_users
    UNION
    SELECT business_id FROM accounter_schema.invitations
  ) AS tenant;
`;

/**
 * Every ingested execution of every security business in the read scope, with what picks the
 * listing to price it by. Only the dates and units leave this query for the held periods: the
 * owner is the security business, and nothing of it reaches the global price tables.
 */
const getEodHoldingExecutions = sql<IGetEodHoldingExecutionsQuery>`
  SELECT
    bs.id AS "security_business_id!",
    bs.isin AS "isin!",
    bs.currency_code::text AS currency,
    bs.symbol AS bank_symbol,
    to_char(t.trade_date, 'YYYY-MM-DD') AS "trade_date!",
    t.trade_type AS "trade_type!",
    t.nv::text AS nv
  FROM accounter_schema.poalim_securities_transactions t
  INNER JOIN accounter_schema.security_identifiers si
    ON si.owner_id = t.owner_id
    AND si.identifier_type = 'POALIM_SECURITY_KEY'
    AND si.identifier_value = t.security
  INNER JOIN accounter_schema.businesses_securities bs
    ON bs.id = si.business_id
  ORDER BY bs.id, t.trade_date, t.id;
`;

const getEodListings = sql<IGetEodListingsQuery>`
  SELECT l.isin, l.wanted_currency, l.symbol, l.listing_currency, l.resolved_at
  FROM accounter_schema.security_eod_listings l
  INNER JOIN unnest($isins::text[], $wantedCurrencies::text[]) AS k(isin, wanted_currency)
    ON k.isin = l.isin AND k.wanted_currency = l.wanted_currency
  WHERE l.provider = $provider!;
`;

const upsertEodListing = sql<IUpsertEodListingQuery>`
  INSERT INTO accounter_schema.security_eod_listings (
    provider, isin, wanted_currency, symbol, exchange, listing_currency, name, resolved_at
  )
  VALUES (
    $provider!, $isin!, $wantedCurrency!, $symbol, $exchange, $listingCurrency, $name, now()
  )
  ON CONFLICT (provider, isin, wanted_currency) DO UPDATE SET
    symbol = EXCLUDED.symbol,
    exchange = EXCLUDED.exchange,
    listing_currency = EXCLUDED.listing_currency,
    name = EXCLUDED.name,
    resolved_at = EXCLUDED.resolved_at;
`;

const getEodFetchedRanges = sql<IGetEodFetchedRangesQuery>`
  SELECT
    symbol,
    to_char(from_date, 'YYYY-MM-DD') AS "from_date!",
    to_char(to_date, 'YYYY-MM-DD') AS "to_date!"
  FROM accounter_schema.security_eod_fetched_ranges
  WHERE provider = $provider!
    AND symbol = ANY($symbols::text[])
    AND (retry_after IS NULL OR retry_after > now())
  ORDER BY symbol, from_date;
`;

const insertEodFetchedRange = sql<IInsertEodFetchedRangeQuery>`
  INSERT INTO accounter_schema.security_eod_fetched_ranges (
    provider, symbol, from_date, to_date, retry_after
  )
  VALUES ($provider!, $symbol!, $fromDate!::date, $toDate!::date, $retryAfter::timestamptz);
`;

/** Records whose wait is over: they no longer cover anything, so they are dropped */
const deleteExpiredEodFetchedRanges = sql<IDeleteExpiredEodFetchedRangesQuery>`
  DELETE FROM accounter_schema.security_eod_fetched_ranges
  WHERE provider = $provider!
    AND symbol = $symbol!
    AND retry_after <= now();
`;

const upsertEodPrices = sql<IUpsertEodPricesQuery>`
  INSERT INTO accounter_schema.security_eod_prices (
    provider, symbol, price_date, close, adjusted_close, currency, volume
  )
  VALUES $$prices(provider!, symbol!, priceDate!, close!, adjustedClose, currency, volume)
  ON CONFLICT (provider, symbol, price_date) DO UPDATE SET
    close = EXCLUDED.close,
    adjusted_close = EXCLUDED.adjusted_close,
    currency = EXCLUDED.currency,
    volume = EXCLUDED.volume,
    fetched_at = now();
`;

/** The last stored close of each listing on or before each date */
const getLatestEodPrices = sql<IGetLatestEodPricesQuery>`
  SELECT
    k.symbol AS "asked_symbol!",
    to_char(k.asked_date, 'YYYY-MM-DD') AS "asked_date!",
    to_char(p.price_date, 'YYYY-MM-DD') AS "price_date!",
    p.close::text AS "close!",
    p.adjusted_close::text AS adjusted_close,
    p.currency
  FROM unnest($symbols::text[], $dates::date[]) AS k(symbol, asked_date)
  CROSS JOIN LATERAL (
    SELECT price_date, close, adjusted_close, currency
    FROM accounter_schema.security_eod_prices latest
    WHERE latest.provider = $provider!
      AND latest.symbol = k.symbol
      AND latest.price_date <= k.asked_date
    ORDER BY latest.price_date DESC
    LIMIT 1
  ) p;
`;

/** What to price: a security as held in one currency, and the days it was held */
export type EodTarget = {
  isin: string;
  /** The currency it is held in (ISO code); picks among its listings */
  currency: string | null;
  /** The bank's symbol, whose exchange suffix (`SPXS LN`) also picks among them */
  bankSymbol: string | null;
  held: DateRange[];
};

export type EodListingRef = {
  isin: string;
  wantedCurrency: string;
  /** Null when the provider has no listing of it */
  symbol: string | null;
  listingCurrency: string | null;
};

export type StoredEodPrice = {
  symbol: string;
  /** The trading day of the close */
  date: TimelessDateString;
  /** As traded on the day, in the unit of `currency` */
  close: number;
  adjustedClose: number | null;
  /** The price unit as the provider reports it, e.g. GBX */
  currency: string | null;
};

export type EodSyncFailure = { symbol: string; message: string };

export type EodPricesSyncResult = {
  /** Securities (ISIN and currency) that some tenant held */
  securities: number;
  /** Listings looked up at the provider this run */
  listingsLookedUp: number;
  /** Held securities the provider has no listing of */
  listingsMissing: number;
  /** Price requests sent this run */
  priceRequests: number;
  /** Closes stored (new or refreshed) */
  pricesStored: number;
  /**
   * Price requests the provider answered with no closes at all: a range of holidays only, a listing
   * it stopped carrying, or dates older than the plan's history. Asked again later.
   */
  requestsWithoutCloses: number;
  /**
   * Price requests whose closes start well after the range does: the plan's history is shorter, or
   * the listing is younger than the holding. The days before are asked again later.
   */
  requestsShortOfHistory: number;
  /** Price requests still to send when the run stopped; 0 when it finished */
  pendingRequests: number;
  /**
   * Why the run stopped early: its request budget, the provider's quota, the provider failing to
   * answer (a network error, a timeout or a server error), or the caller's deadline
   */
  stoppedBy: EodSyncStop | null;
  /** Listings whose prices failed; the rest of the run went on */
  failures: EodSyncFailure[];
  /** True when EODHD is not configured or another instance holds the sync lock */
  skipped: boolean;
};

export type EodSyncStop = 'BUDGET' | 'QUOTA' | 'UNAVAILABLE' | 'DEADLINE';

type EnsureOptions = {
  today: TimelessDateString;
  maxRequests: number;
  /** Ends the run where it is: the requests not sent yet are left for a later run */
  signal?: AbortSignal;
};

/**
 * Provider fetches running in this process: the scheduled sync and request-time fetches share one
 * client account, so a request does not fetch while another fetch may be asking for the same days
 * (neither sees the other's fetched ranges until it commits). Another server instance can still
 * overlap; what both store is the same closes.
 */
let fetchesInProgress = 0;

const listingKey = (isin: string, wantedCurrency: string) => `${isin}|${wantedCurrency}`;

const wantedCurrencyOf = (currency: string | null) => currency?.trim().toUpperCase() ?? '';

/**
 * Day-end prices of securities from EODHD into the global `security_eod_prices`, for the dates
 * some tenant held each security, fetched once and kept.
 *
 * Works on global tables through `DBProvider`, so it serves both the scheduled job (outside DI)
 * and the request-time lookups of `SecurityEodPricesProvider`. The only tenant data it reads is in
 * `sync`, under a read scope widened to every tenant in a READ ONLY transaction.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class SecurityEodPricesSyncProvider {
  constructor(
    private dbProvider: DBProvider,
    private eodhd: EodhdClient,
  ) {}

  public get isConfigured(): boolean {
    return this.eodhd.isConfigured;
  }

  /**
   * Fetches what is missing for every security any tenant held, for the days it was held up to
   * yesterday, at most `maxRequests` provider calls (each search and each price range is one).
   * Safe to run again: it only asks for what was never asked.
   */
  public async sync(options: { now?: Date; maxRequests: number }): Promise<EodPricesSyncResult> {
    const result = emptyResult();
    if (!this.eodhd.isConfigured) {
      return { ...result, skipped: true };
    }
    const today = instantToTimelessDate(options.now ?? new Date(), TENANT_TIMEZONE);

    const { client: lockClient, isLost, release } = await holdConnection(this.dbProvider.pool);
    // A session lock outlives a failed unlock on a pooled connection, and every later run would
    // then skip. So a connection whose lock state is unknown is destroyed, not returned.
    let lockStateUnknown = true;
    try {
      const [{ locked } = { locked: false }] = await tryEodSyncLock.run(undefined, lockClient);
      lockStateUnknown = false;
      if (!locked) {
        return { ...result, skipped: true };
      }
      lockStateUnknown = true;
      fetchesInProgress++;
      try {
        const targets = await this.getHeldTargets(addDaysToTimelessDate(today, -1));
        return await this.ensurePrices(targets, { today, maxRequests: options.maxRequests });
      } finally {
        fetchesInProgress--;
        // A connection that dropped took its lock with it, and what the run did still counts.
        if (!isLost()) {
          await releaseEodSyncLock.run(undefined, lockClient);
          lockStateUnknown = false;
        }
      }
    } finally {
      release(lockStateUnknown);
    }
  }

  /**
   * The securities held by any tenant and the days they were held, through `through`. Read in a
   * READ ONLY transaction whose read scope is widened to every tenant: tenant isolation is row level
   * security, which applies to the application's own role too.
   */
  public async getHeldTargets(through: TimelessDateString): Promise<EodTarget[]> {
    const { client, release } = await holdConnection(this.dbProvider.pool);
    try {
      await client.query('BEGIN READ ONLY');
      const rows = await readHoldingExecutionsAcrossTenants(client);
      await client.query('COMMIT');
      return heldTargetsFromRows(rows, through);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      release();
    }
  }

  /**
   * `ensurePrices`, unless the scheduled sync or another request is fetching in this process: then
   * null, and the caller serves what is stored. For request-time fetches.
   */
  public async ensurePricesUnlessBusy(
    targets: readonly EodTarget[],
    options: EnsureOptions,
  ): Promise<EodPricesSyncResult | null> {
    if (fetchesInProgress > 0) {
      return null;
    }
    fetchesInProgress++;
    try {
      return await this.ensurePrices(targets, options);
    } finally {
      fetchesInProgress--;
    }
  }

  /**
   * Makes sure the closes of the targets' held days are stored: resolves each security's listing
   * (once), then asks the provider for the days never asked before. Stops early at the request
   * budget, the provider's quota, an unavailable provider or the signal, keeping what it stored. A
   * missing token or a refused one throws.
   */
  public async ensurePrices(
    targets: readonly EodTarget[],
    { today, maxRequests, signal }: EnsureOptions,
  ): Promise<EodPricesSyncResult> {
    const result = emptyResult();
    result.securities = targets.length;
    if (targets.length === 0) {
      return result;
    }
    let budget = maxRequests;

    const stop = (reason: EodSyncStop) => {
      result.stoppedBy ??= reason;
    };
    /** Whether an error ends the run; it also records why */
    const endsRun = (error: unknown): boolean => {
      if (error instanceof EodhdQuotaError) {
        stop('QUOTA');
        return true;
      }
      if (error instanceof EodhdUnavailableError) {
        stop(signal?.aborted ? 'DEADLINE' : 'UNAVAILABLE');
        return true;
      }
      return false;
    };

    // 1. Listings: stored, or looked up now
    const listings = await this.getListings(
      targets.map(target => ({ isin: target.isin, currency: target.currency })),
    );
    const retryBefore = addDaysToTimelessDate(today, -EOD_MISSING_LISTING_RETRY_DAYS);
    for (const target of targets) {
      const key = listingKey(target.isin, wantedCurrencyOf(target.currency));
      const stored = listings.get(key);
      const stale = stored && !stored.symbol && stored.resolvedAt < retryBefore;
      if (stored && !stale) {
        continue;
      }
      if (result.stoppedBy) {
        break;
      }
      if (budget <= 0) {
        stop('BUDGET');
        break;
      }
      if (signal?.aborted) {
        stop('DEADLINE');
        break;
      }
      budget--;
      result.listingsLookedUp++;
      try {
        listings.set(key, await this.lookUpListing(target, signal));
      } catch (error) {
        if (endsRun(error)) {
          break;
        }
        if (error instanceof EodhdAuthError) {
          throw error;
        }
        result.failures.push({ symbol: target.isin, message: (error as Error).message });
      }
    }

    // 2. The held days of each listing, joined across the targets priced by it
    const heldBySymbol = new Map<string, DateRange[]>();
    const unitBySymbol = new Map<string, string | null>();
    for (const target of targets) {
      const listing = listings.get(listingKey(target.isin, wantedCurrencyOf(target.currency)));
      if (!listing) {
        continue;
      }
      if (!listing.symbol) {
        result.listingsMissing++;
        continue;
      }
      heldBySymbol.set(listing.symbol, [
        ...(heldBySymbol.get(listing.symbol) ?? []),
        ...target.held,
      ]);
      unitBySymbol.set(listing.symbol, listing.listingCurrency);
    }

    // 3. What was never asked, then ask
    const lastDay = addDaysToTimelessDate(today, -1);
    const fetched = await this.getFetchedRanges([...heldBySymbol.keys()]);
    const requests: Array<{ symbol: string; range: DateRange }> = [];
    for (const [symbol, held] of heldBySymbol) {
      for (const range of planEodRequests(held, fetched.get(symbol) ?? [], lastDay)) {
        requests.push({ symbol, range });
      }
    }

    for (const [index, { symbol, range }] of requests.entries()) {
      if (result.stoppedBy) {
        result.pendingRequests = requests.length - index;
        break;
      }
      if (budget <= 0 || signal?.aborted) {
        stop(budget <= 0 ? 'BUDGET' : 'DEADLINE');
        result.pendingRequests = requests.length - index;
        break;
      }
      budget--;
      result.priceRequests++;
      try {
        const fetched = await this.fetchAndStore(
          symbol,
          unitBySymbol.get(symbol) ?? null,
          range,
          today,
          signal,
        );
        result.pricesStored += fetched.stored;
        if (fetched.stored === 0) {
          result.requestsWithoutCloses++;
        } else if (fetched.startsLate) {
          result.requestsShortOfHistory++;
        }
      } catch (error) {
        if (endsRun(error)) {
          result.pendingRequests = requests.length - index;
          break;
        }
        if (error instanceof EodhdAuthError) {
          throw error;
        }
        result.failures.push({ symbol, message: (error as Error).message });
      }
    }

    return result;
  }

  /** The stored listing of each security and currency, by `isin|CURRENCY` */
  public async getListings(
    keys: readonly { isin: string; currency: string | null }[],
  ): Promise<Map<string, EodListingRef & { resolvedAt: TimelessDateString }>> {
    const rows = await getEodListings.run(
      {
        provider: EODHD_PROVIDER,
        isins: keys.map(key => key.isin),
        wantedCurrencies: keys.map(key => wantedCurrencyOf(key.currency)),
      },
      this.dbProvider,
    );
    return new Map(
      rows.map(row => [
        listingKey(row.isin, row.wanted_currency),
        {
          isin: row.isin,
          wantedCurrency: row.wanted_currency,
          symbol: row.symbol,
          listingCurrency: row.listing_currency,
          resolvedAt: row.resolved_at.toISOString().slice(0, 10) as TimelessDateString,
        },
      ]),
    );
  }

  /** The last stored close of each listing on or before each date; null where none is stored */
  public async getLatestPrices(
    keys: readonly { symbol: string; date: TimelessDateString }[],
  ): Promise<Array<StoredEodPrice | null>> {
    if (keys.length === 0) {
      return [];
    }
    const rows = await getLatestEodPrices.run(
      {
        provider: EODHD_PROVIDER,
        symbols: keys.map(key => key.symbol),
        dates: keys.map(key => key.date),
      },
      this.dbProvider,
    );
    const byKey = new Map(rows.map(row => [`${row.asked_symbol}|${row.asked_date}`, row]));
    return keys.map(key => {
      const row = byKey.get(`${key.symbol}|${key.date}`);
      return row
        ? {
            symbol: key.symbol,
            date: row.price_date as TimelessDateString,
            close: Number(row.close),
            adjustedClose: row.adjusted_close == null ? null : Number(row.adjusted_close),
            currency: row.currency,
          }
        : null;
    });
  }

  private async lookUpListing(
    target: EodTarget,
    signal?: AbortSignal,
  ): Promise<EodListingRef & { resolvedAt: TimelessDateString }> {
    const found = chooseEodListing(await this.eodhd.searchByIsin(target.isin, { signal }), {
      isin: target.isin,
      currency: target.currency,
      bankSymbol: target.bankSymbol,
    });
    const wantedCurrency = wantedCurrencyOf(target.currency);
    await upsertEodListing.run(
      {
        provider: EODHD_PROVIDER,
        isin: target.isin,
        wantedCurrency,
        symbol: found?.symbol ?? null,
        exchange: found?.exchange ?? null,
        listingCurrency: found?.currency ?? null,
        name: found?.name ?? null,
      },
      this.dbProvider,
    );
    return {
      isin: target.isin,
      wantedCurrency,
      symbol: found?.symbol ?? null,
      listingCurrency: found?.currency ?? null,
      resolvedAt: instantToTimelessDate(new Date(), TENANT_TIMEZONE),
    };
  }

  /**
   * The date ranges already asked of the provider per listing, those due to be asked again left
   * out. A date inside one has every close the provider had of it; a date outside may still gain
   * one.
   */
  public async getFetchedRanges(symbols: readonly string[]): Promise<Map<string, DateRange[]>> {
    const ranges = new Map<string, DateRange[]>();
    if (symbols.length === 0) {
      return ranges;
    }
    const rows = await getEodFetchedRanges.run(
      { provider: EODHD_PROVIDER, symbols: [...symbols] },
      this.dbProvider,
    );
    for (const row of rows) {
      const range = {
        from: row.from_date as TimelessDateString,
        to: row.to_date as TimelessDateString,
      };
      ranges.set(row.symbol, [...(ranges.get(row.symbol) ?? []), range]);
    }
    return ranges;
  }

  /** One provider request: its closes and the range it settled, stored together */
  private async fetchAndStore(
    symbol: string,
    listingCurrency: string | null,
    range: DateRange,
    today: TimelessDateString,
    signal?: AbortSignal,
  ): Promise<{ stored: number; startsLate: boolean }> {
    const prices = await this.eodhd.getEndOfDayPrices(symbol, range.from, range.to, { signal });
    const first = prices.at(0)?.date;
    const last = prices.at(-1)?.date;
    const received = first && last ? { first, last } : null;
    const records = fetchedRangesToRecord(range, received, today);
    const now = Date.now();

    const { client, release } = await holdConnection(this.dbProvider.pool);
    try {
      await client.query('BEGIN');
      if (prices.length > 0) {
        await upsertEodPrices.run(
          {
            prices: prices.map(price => ({
              provider: EODHD_PROVIDER,
              symbol,
              priceDate: price.date,
              close: price.close,
              adjustedClose: price.adjustedClose,
              currency: listingCurrency,
              volume: price.volume,
            })),
          },
          client,
        );
      }
      await deleteExpiredEodFetchedRanges.run({ provider: EODHD_PROVIDER, symbol }, client);
      for (const record of records) {
        await insertEodFetchedRange.run(
          {
            provider: EODHD_PROVIDER,
            symbol,
            fromDate: record.from,
            toDate: record.to,
            retryAfter:
              record.retryAfterHours == null
                ? null
                : new Date(now + record.retryAfterHours * 3_600_000),
          },
          client,
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      release();
    }
    return { stored: prices.length, startsLate: closesStartLate(range, received) };
  }
}

export type HoldingExecutionRow = IGetEodHoldingExecutionsResult;

/**
 * Every ingested execution of every tenant, read on `client`, which must be inside a transaction:
 * the read scope is widened for that transaction only. Run it READ ONLY.
 */
export async function readHoldingExecutionsAcrossTenants(
  client: PoolClient,
): Promise<HoldingExecutionRow[]> {
  await widenEodSyncReadScope.run(undefined, client);
  return getEodHoldingExecutions.run(undefined, client);
}

/**
 * The securities held and the days they were held, through `through`: held periods per security
 * business (one owner's holding), joined per ISIN and currency across owners.
 */
export function heldTargetsFromRows(
  rows: readonly HoldingExecutionRow[],
  through: TimelessDateString,
): EodTarget[] {
  const byBusiness = new Map<
    string,
    { row: HoldingExecutionRow; executions: HoldingExecution[] }
  >();
  for (const row of rows) {
    const execution: HoldingExecution = {
      trade_date: row.trade_date as TimelessDateString,
      trade_type: row.trade_type,
      nv: row.nv,
    };
    const entry = byBusiness.get(row.security_business_id);
    if (entry) {
      entry.executions.push(execution);
    } else {
      byBusiness.set(row.security_business_id, { row, executions: [execution] });
    }
  }

  const targets = new Map<string, EodTarget>();
  for (const { row, executions } of byBusiness.values()) {
    const held = heldPeriods(executions, through);
    if (held.length === 0) {
      continue;
    }
    const key = listingKey(row.isin, wantedCurrencyOf(row.currency));
    const target = targets.get(key);
    if (target) {
      target.held = mergeRanges([...target.held, ...held]);
      target.bankSymbol ??= row.bank_symbol;
    } else {
      targets.set(key, {
        isin: row.isin,
        currency: row.currency,
        bankSymbol: row.bank_symbol,
        held: mergeRanges(held),
      });
    }
  }
  return [...targets.values()];
}

function emptyResult(): EodPricesSyncResult {
  return {
    securities: 0,
    listingsLookedUp: 0,
    listingsMissing: 0,
    priceRequests: 0,
    pricesStored: 0,
    requestsWithoutCloses: 0,
    requestsShortOfHistory: 0,
    pendingRequests: 0,
    stoppedBy: null,
    failures: [],
    skipped: false,
  };
}
