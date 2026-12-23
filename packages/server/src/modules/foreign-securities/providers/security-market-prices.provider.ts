import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { addDaysToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  mergeMarketPriceHistories,
  pickMarketPrice,
  quantitiesByAccountOnDate,
  toCurrencyDivider,
  type MarketPrice,
  type MarketValueShare,
  type SecurityMarketPriceSource,
  type StoredMarketPrice,
} from '../helpers/security-market-price.helper.js';
import {
  adjustPriceForHolding,
  adjustStoredPrice,
  detectSecuritySplitEvents,
  planSplitAdjustments,
  planTelAvivSplitAdjustments,
  planUnknownSplitAdjustments,
  SPLIT_EFFECTIVE_WINDOW_DAYS,
  type KeySplitAdjustments,
  type PriceRestatement,
  type SecuritySplit,
  type SplitClose,
} from '../helpers/security-splits.helper.js';
import type {
  IGetLatestSecurityHistoryWritesQuery,
  IGetLatestSecurityMarketPricesQuery,
  IGetSecurityMarketPriceHistoriesQuery,
  IGetSecurityPriceRestatementsQuery,
  SecurityBusinessRow,
  SecurityExecutionRow,
} from '../types.js';
import { ForeignSecuritiesProvider, type OwnedSecurityKey } from './foreign-securities.provider.js';
import { SecurityBusinessesProvider } from './security-businesses.provider.js';

/**
 * The last price of each security on or before each date asked for. Every security has its own
 * trading calendar, so a price is never looked up on a date, only on or before it. The unique key
 * on owner, key and date serves the backwards scan.
 *
 * Owner explicit, like the other per-key reads of this module: RLS narrows to the request's whole
 * business scope, and a key is only unique within one owner. Dates go out as text so no time zone
 * touches them.
 */
const getLatestSecurityMarketPrices = sql<IGetLatestSecurityMarketPricesQuery>`
  SELECT
    u.owner_id AS asked_owner_id,
    u.security_key AS asked_security_key,
    to_char(u.asked_date, 'YYYY-MM-DD') AS asked_date,
    p.id,
    p.owner_id,
    p.security_key,
    to_char(p.price_date, 'YYYY-MM-DD') AS price_date,
    p.close_price::text AS close_price,
    p.currency_code,
    p.currency_divider::text AS currency_divider,
    p.source,
    p.fetched_at,
    p.basis_restatement_id
  FROM unnest($ownerIds::uuid[], $securityKeys::text[], $dates::date[])
    AS u(owner_id, security_key, asked_date)
  CROSS JOIN LATERAL (
    SELECT *
    FROM accounter_schema.poalim_security_prices latest
    WHERE latest.owner_id = u.owner_id
      AND latest.security_key = u.security_key
      AND latest.price_date <= u.asked_date
    ORDER BY latest.price_date DESC
    LIMIT 1
  ) p;
`;

/** Every stored price of each security within each date range asked for, both ends included */
const getSecurityMarketPriceHistories = sql<IGetSecurityMarketPriceHistoriesQuery>`
  SELECT
    u.owner_id AS asked_owner_id,
    u.security_key AS asked_security_key,
    to_char(u.from_date, 'YYYY-MM-DD') AS asked_from_date,
    to_char(u.to_date, 'YYYY-MM-DD') AS asked_to_date,
    p.id,
    p.owner_id,
    p.security_key,
    to_char(p.price_date, 'YYYY-MM-DD') AS price_date,
    p.close_price::text AS close_price,
    p.currency_code,
    p.currency_divider::text AS currency_divider,
    p.source,
    p.fetched_at,
    p.basis_restatement_id
  FROM unnest($ownerIds::uuid[], $securityKeys::text[], $fromDates::date[], $toDates::date[])
    AS u(owner_id, security_key, from_date, to_date)
  INNER JOIN accounter_schema.poalim_security_prices p
    ON p.owner_id = u.owner_id
    AND p.security_key = u.security_key
    AND p.price_date BETWEEN u.from_date AND u.to_date
  ORDER BY p.price_date, p.security_key;
`;

/**
 * When each key's latest HISTORY price was written: whether a scrape since a split's booking can
 * confirm the bank's rewrite of the history for it.
 *
 * MAX(fetched_at) reads every HISTORY row of a key: no index orders them by write time. That is
 * deliberate. The unique constraint's index (owner_id, security_key, price_date) narrows the read
 * to the key's own rows, one per trading day, a few thousand at most, and it runs once per key and
 * request. An index on fetched_at would cost every upload a write for that.
 */
const getLatestSecurityHistoryWrites = sql<IGetLatestSecurityHistoryWritesQuery>`
  SELECT
    u.owner_id AS asked_owner_id,
    u.security_key AS asked_security_key,
    MAX(p.fetched_at) AS latest_fetched_at
  FROM unnest($ownerIds::uuid[], $securityKeys::text[]) AS u(owner_id, security_key)
  LEFT JOIN accounter_schema.poalim_security_prices p
    ON p.owner_id = u.owner_id
    AND p.security_key = u.security_key
    AND p.source = 'HISTORY'
  GROUP BY u.owner_id, u.security_key;
`;

/**
 * The detected rewrites of each key's stored history, open or applied, in the order they are
 * matched to splits in: first detection, then id
 */
const getSecurityPriceRestatements = sql<IGetSecurityPriceRestatementsQuery>`
  SELECT
    u.owner_id AS asked_owner_id,
    u.security_key AS asked_security_key,
    r.id,
    r.first_detected_at,
    to_char(r.last_changed_date, 'YYYY-MM-DD') AS last_changed_date,
    r.implied_ratio::text AS implied_ratio,
    r.applied_at
  FROM unnest($ownerIds::uuid[], $securityKeys::text[]) AS u(owner_id, security_key)
  INNER JOIN accounter_schema.poalim_security_price_restatements r
    ON r.owner_id = u.owner_id
    AND r.security_key = u.security_key
  ORDER BY r.first_detected_at, r.id;
`;

export type LatestPriceKey = { ownerId: string; securityKey: string; date: TimelessDateString };

export type PriceHistoryKey = {
  ownerId: string;
  securityKey: string;
  from: TimelessDateString;
  to: TimelessDateString;
};

type StoredPriceRow = {
  id: string | null;
  owner_id: string | null;
  security_key: string | null;
  price_date: string | null;
  close_price: string | null;
  currency_code: string | null;
  currency_divider: string | null;
  source: string | null;
  fetched_at: Date | null;
  basis_restatement_id: string | null;
};

const latestPriceCacheKey = (key: LatestPriceKey) =>
  `${key.ownerId}|${key.securityKey}|${key.date}`;

const priceHistoryCacheKey = (key: PriceHistoryKey) =>
  `${key.ownerId}|${key.securityKey}|${key.from}|${key.to}`;

const ownedKey = (ownerId: string, securityKey: string) => `${ownerId}|${securityKey}`;

/** An open end for a date range: every stored price after a date */
const FAR_FUTURE_DATE = '9999-12-31' as TimelessDateString;

function toStoredMarketPrice(row: StoredPriceRow): StoredMarketPrice {
  return {
    id: row.id as string,
    ownerId: row.owner_id as string,
    securityKey: row.security_key as string,
    date: row.price_date as TimelessDateString,
    source: row.source as SecurityMarketPriceSource,
    closePrice: Number(row.close_price),
    currencyDivider: toCurrencyDivider(row.currency_divider),
    currencyCode: row.currency_code,
    fetchedAt: row.fetched_at as Date,
    basisRestatementId: row.basis_restatement_id,
  };
}

/**
 * Reads the market prices of securities that the scraper stores in `poalim_security_prices`
 * (written by `PoalimSecurityPricesProvider` in the scraper-ingestion module), per Poalim key and
 * for a security business, with the split adjustment applied.
 *
 * Unrelated to the prices entered by hand for a year-end valuation.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SecurityMarketPricesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private securityBusinessesProvider: SecurityBusinessesProvider,
    private foreignSecuritiesProvider: ForeignSecuritiesProvider,
  ) {}

  private async batchLatestPrices(
    keys: readonly LatestPriceKey[],
  ): Promise<(StoredMarketPrice | null)[]> {
    const rows = await getLatestSecurityMarketPrices.run(
      {
        ownerIds: keys.map(key => key.ownerId),
        securityKeys: keys.map(key => key.securityKey),
        dates: keys.map(key => key.date),
      },
      this.db,
    );
    const byKey = new Map(
      rows.map(row => [
        latestPriceCacheKey({
          ownerId: row.asked_owner_id as string,
          securityKey: row.asked_security_key as string,
          date: row.asked_date as TimelessDateString,
        }),
        toStoredMarketPrice(row),
      ]),
    );
    return keys.map(key => byKey.get(latestPriceCacheKey(key)) ?? null);
  }

  /** The last stored price of a Poalim key on or before a date, null when there is none */
  public latestPriceLoader = new DataLoader(
    (keys: readonly LatestPriceKey[]) => this.batchLatestPrices(keys),
    { cacheKeyFn: latestPriceCacheKey },
  );

  private async batchPriceHistories(
    keys: readonly PriceHistoryKey[],
  ): Promise<StoredMarketPrice[][]> {
    const rows = await getSecurityMarketPriceHistories.run(
      {
        ownerIds: keys.map(key => key.ownerId),
        securityKeys: keys.map(key => key.securityKey),
        fromDates: keys.map(key => key.from),
        toDates: keys.map(key => key.to),
      },
      this.db,
    );
    const byKey = new Map<string, StoredMarketPrice[]>();
    for (const row of rows) {
      const cacheKey = priceHistoryCacheKey({
        ownerId: row.asked_owner_id as string,
        securityKey: row.asked_security_key as string,
        from: row.asked_from_date as TimelessDateString,
        to: row.asked_to_date as TimelessDateString,
      });
      const group = byKey.get(cacheKey);
      if (group) {
        group.push(toStoredMarketPrice(row));
      } else {
        byKey.set(cacheKey, [toStoredMarketPrice(row)]);
      }
    }
    return keys.map(key => byKey.get(priceHistoryCacheKey(key)) ?? []);
  }

  /** The stored prices of a Poalim key from one date to another, both included, oldest first */
  public priceHistoryLoader = new DataLoader(
    (keys: readonly PriceHistoryKey[]) => this.batchPriceHistories(keys),
    { cacheKeyFn: priceHistoryCacheKey },
  );

  private async batchLatestHistoryWrites(
    keys: readonly OwnedSecurityKey[],
  ): Promise<(Date | null)[]> {
    const rows = await getLatestSecurityHistoryWrites.run(
      {
        ownerIds: keys.map(key => key.ownerId),
        securityKeys: keys.map(key => key.securityKey),
      },
      this.db,
    );
    const byKey = new Map(
      rows.map(row => [
        ownedKey(row.asked_owner_id as string, row.asked_security_key as string),
        row.latest_fetched_at,
      ]),
    );
    return keys.map(key => byKey.get(ownedKey(key.ownerId, key.securityKey)) ?? null);
  }

  /** When a Poalim key's latest HISTORY price was written, null when it has none */
  public latestHistoryWriteLoader = new DataLoader(
    (keys: readonly OwnedSecurityKey[]) => this.batchLatestHistoryWrites(keys),
    { cacheKeyFn: key => ownedKey(key.ownerId, key.securityKey) },
  );

  /**
   * Why a security business has no market price on or before a date: whether it has a Poalim key
   * at all, and the earliest price stored after the date (its date and source), if any. Only the
   * stored rows are read, with no split adjustment: the caller only says what is missing.
   */
  public async getMarketPriceGap(
    securityBusiness: SecurityBusinessRow,
    date: TimelessDateString,
  ): Promise<{
    hasPoalimKey: boolean;
    firstPriceAfter: { date: TimelessDateString; source: SecurityMarketPriceSource } | null;
  }> {
    const keys = await this.getPoalimKeys(securityBusiness);
    if (keys.length === 0) {
      return { hasPoalimKey: false, firstPriceAfter: null };
    }
    const histories = await this.priceHistoryLoader.loadMany(
      keys.map(securityKey => ({
        ownerId: securityBusiness.owner_id,
        securityKey,
        from: addDaysToTimelessDate(date, 1),
        to: FAR_FUTURE_DATE,
      })),
    );
    let firstPriceAfter: { date: TimelessDateString; source: SecurityMarketPriceSource } | null =
      null;
    for (const history of histories) {
      if (history instanceof Error) {
        throw history;
      }
      // oldest first
      const first = history[0];
      if (first && (!firstPriceAfter || first.date < firstPriceAfter.date)) {
        firstPriceAfter = { date: first.date, source: first.source };
      }
    }
    return { hasPoalimKey: true, firstPriceAfter };
  }

  /** The Poalim keys a security business is known by, within its own owner */
  private async getPoalimKeys(securityBusiness: SecurityBusinessRow): Promise<string[]> {
    const identifiers = await this.securityBusinessesProvider.getIdentifiersByBusinessIdLoader.load(
      securityBusiness.id,
    );
    return identifiers
      .filter(
        identifier =>
          identifier.identifier_type === 'POALIM_SECURITY_KEY' &&
          identifier.owner_id === securityBusiness.owner_id,
      )
      .map(identifier => identifier.identifier_value);
  }

  private async batchRestatements(
    keys: readonly OwnedSecurityKey[],
  ): Promise<PriceRestatement[][]> {
    const rows = await getSecurityPriceRestatements.run(
      {
        ownerIds: keys.map(key => key.ownerId),
        securityKeys: keys.map(key => key.securityKey),
      },
      this.db,
    );
    const byKey = new Map<string, PriceRestatement[]>();
    for (const row of rows) {
      const cacheKey = ownedKey(row.asked_owner_id as string, row.asked_security_key as string);
      const restatement: PriceRestatement = {
        id: row.id,
        securityKey: row.asked_security_key as string,
        firstDetectedAt: row.first_detected_at,
        lastChangedDate: row.last_changed_date as TimelessDateString | null,
        impliedRatio: row.implied_ratio == null ? null : Number(row.implied_ratio),
        appliedAt: row.applied_at,
      };
      const group = byKey.get(cacheKey);
      if (group) {
        group.push(restatement);
      } else {
        byKey.set(cacheKey, [restatement]);
      }
    }
    return keys.map(key => byKey.get(ownedKey(key.ownerId, key.securityKey)) ?? []);
  }

  /** The bank's detected rewrites of a Poalim key's stored history, open or applied */
  public restatementsLoader = new DataLoader(
    (keys: readonly OwnedSecurityKey[]) => this.batchRestatements(keys),
    { cacheKeyFn: key => ownedKey(key.ownerId, key.securityKey) },
  );

  /**
   * A key's stored HISTORY closes before each of its splits' bookings: the window its effective day
   * is looked for in, and as many days again before it, for the close the window's first day is
   * compared with
   */
  private async getClosesBeforeBookings(
    ownerId: string,
    securityKey: string,
    splits: readonly SecuritySplit[],
  ): Promise<SplitClose[]> {
    const histories = await this.priceHistoryLoader.loadMany(
      splits
        .filter(split => split.securityKey === securityKey)
        .map(split => ({
          ownerId,
          securityKey,
          from: addDaysToTimelessDate(split.date, -2 * SPLIT_EFFECTIVE_WINDOW_DAYS),
          to: addDaysToTimelessDate(split.date, -1),
        })),
    );
    const closes = new Map<string, SplitClose>();
    for (const history of histories) {
      if (history instanceof Error) {
        throw history;
      }
      for (const price of history) {
        if (price.source === 'HISTORY') {
          closes.set(price.date, { date: price.date, closePrice: price.closePrice });
        }
      }
    }
    return [...closes.values()];
  }

  /** Memo for {@link getSplitAdjustment}; the provider lives for one operation */
  private splitAdjustmentCache = new Map<string, Promise<KeySplitAdjustments>>();

  /**
   * How a Poalim key's stored prices relate to its splits.
   *
   * A foreign security's history is rewritten by the bank after a split
   * (`planSplitAdjustments`). A Tel Aviv price is real on both sides of it, so only the lag between
   * the split taking effect and its booking matters (`planTelAvivSplitAdjustments`, reading the
   * closes before each booking). Foreign is the bank's `IsForeign` flag of the key, from its newest
   * reference row (`poalim_securities.is_foreign`), not `SecurityBusiness.isForeign`, which is the
   * issuer's country against the tenant's and so is wrong for a dual listing or a local company
   * listed only abroad. That the bank's flag means where the security trades, not where its issuer
   * is, is inferred and not confirmed. A key with no reference row, or no flag on it, is unknown
   * (`planUnknownSplitAdjustments`): its prices are not adjusted, and a price before a split's
   * booking, or a value taken at one, is unconfirmed.
   *
   * Every plan also gets the splits detection rejected, and the splits of the security's other
   * keys: they are unresolved, and leave unconfirmed what lies across them. The key's restatements
   * are loaded whatever its market, so a large rewrite of a key thought Tel Aviv or unknown leaves
   * the prices it changed unconfirmed.
   *
   * TODO: once the bank's holdings snapshot (`poalim_security_balances`) is stored, its `Source`
   * (TA for Tel Aviv, FN for foreign) is the direct signal; prefer it to `is_foreign`.
   *
   * Every read is a batched loader, so a list of positions costs one query of each kind, not one
   * per key. The splits are read off the security business's executions of the key's owner, every
   * account: a split's bookings, and the transfers that rule one out, span the owner's accounts.
   */
  private getSplitAdjustment(
    securityBusiness: SecurityBusinessRow,
    securityKey: string,
  ): Promise<KeySplitAdjustments> {
    const ownerId = securityBusiness.owner_id;
    const cacheKey = `${securityBusiness.id}|${ownedKey(ownerId, securityKey)}`;
    let cached = this.splitAdjustmentCache.get(cacheKey);
    if (!cached) {
      cached = (async () => {
        const [reference, executions, restatements] = await Promise.all([
          this.foreignSecuritiesProvider.securityByKeyLoader.load({ ownerId, securityKey }),
          this.foreignSecuritiesProvider.executionsBySecurityBusinessIdLoader.load(
            securityBusiness.id,
          ),
          this.restatementsLoader.load({ ownerId, securityKey }),
        ]);
        const { splits, rejected } = detectSecuritySplitEvents(
          executions.filter(row => row.owner_id === ownerId),
        );
        const isForeign = reference?.is_foreign;
        if (isForeign == null) {
          return planUnknownSplitAdjustments({ securityKey, splits, rejected, restatements });
        }
        if (!isForeign) {
          return planTelAvivSplitAdjustments({
            securityKey,
            splits,
            rejected,
            restatements,
            closes: await this.getClosesBeforeBookings(ownerId, securityKey, splits),
          });
        }
        return planSplitAdjustments({
          securityKey,
          splits,
          rejected,
          restatements,
          latestHistoryWrittenAt: await this.latestHistoryWriteLoader.load({
            ownerId,
            securityKey,
          }),
        });
      })();
      this.splitAdjustmentCache.set(cacheKey, cached);
    }
    return cached;
  }

  private async withSplitFactors(
    securityBusiness: SecurityBusinessRow,
    prices: readonly StoredMarketPrice[],
  ): Promise<MarketPrice[]> {
    return Promise.all(
      prices.map(async price => {
        const plan = await this.getSplitAdjustment(securityBusiness, price.securityKey);
        const { splitFactor, confirmed } = adjustStoredPrice(plan, price);
        return { ...price, splitFactor, splitAdjustmentConfirmed: confirmed };
      }),
    );
  }

  /**
   * What a position is valued at on a date: the security's market price (see `getMarketPrice`), and
   * each account's units at the end of the date with the split factor that converts that price to
   * the units the account held (see `adjustPriceForHolding`). An account holds the units after a
   * split from its own booking of it, so the factor differs from `price.splitFactor` between two
   * accounts' bookings of one split, and when the price is older than a split booked by the date.
   * The accounts are those the executions were traded in.
   *
   * Each share carries whether its factor is settled. That is the price's own
   * `splitAdjustmentConfirmed`, except where the account traded between a split taking effect and
   * its booking: from the trade to the booking its units mix both bases
   * (`SplitBooking.unitsUncertainFrom`).
   */
  public async getMarketValue(
    securityBusiness: SecurityBusinessRow,
    executions: readonly SecurityExecutionRow[],
    date: TimelessDateString,
  ): Promise<{ price: MarketPrice | null; shares: MarketValueShare[] }> {
    const quantities = quantitiesByAccountOnDate(executions, date);
    const price = await this.getMarketPrice(securityBusiness, date);
    if (!price) {
      return {
        price,
        shares: [...quantities.values()].map(quantity => ({
          quantity,
          splitFactor: 1,
          confirmed: true,
        })),
      };
    }
    const plan = await this.getSplitAdjustment(securityBusiness, price.securityKey);
    return {
      price,
      shares: [...quantities].map(([accountKey, quantity]) => {
        const { splitFactor, confirmed } = adjustPriceForHolding(plan, price, date, accountKey);
        return { quantity, splitFactor, confirmed };
      }),
    };
  }

  /**
   * A security business's market price on a date: the last price on or before it, of whichever
   * of its Poalim keys has the newest (see `pickMarketPrice`). Null when none is stored.
   */
  public async getMarketPrice(
    securityBusiness: SecurityBusinessRow,
    date: TimelessDateString,
  ): Promise<MarketPrice | null> {
    const keys = await this.getPoalimKeys(securityBusiness);
    const latest = await this.latestPriceLoader.loadMany(
      keys.map(securityKey => ({ ownerId: securityBusiness.owner_id, securityKey, date })),
    );
    const picked = pickMarketPrice(
      latest.map(price => {
        if (price instanceof Error) {
          throw price;
        }
        return price;
      }),
    );
    if (!picked) {
      return null;
    }
    const [adjusted] = await this.withSplitFactors(securityBusiness, [picked]);
    return adjusted;
  }

  /**
   * A security business's stored prices from one date to another, both included, of every one of
   * its Poalim keys: oldest first, then by key.
   */
  public async getMarketPriceHistory(
    securityBusiness: SecurityBusinessRow,
    from: TimelessDateString,
    to: TimelessDateString,
  ): Promise<MarketPrice[]> {
    const keys = await this.getPoalimKeys(securityBusiness);
    const histories = await this.priceHistoryLoader.loadMany(
      keys.map(securityKey => ({ ownerId: securityBusiness.owner_id, securityKey, from, to })),
    );
    return this.withSplitFactors(
      securityBusiness,
      mergeMarketPriceHistories(
        histories.map(history => {
          if (history instanceof Error) {
            throw history;
          }
          return history;
        }),
      ),
    );
  }
}
