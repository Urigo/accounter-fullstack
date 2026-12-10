import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// eslint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type {
  PoalimSecurityPriceInput,
  PoalimSecurityPriceUploadResult,
} from '../../../__generated__/types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  chunk,
  normaliseReplaceSecurityKeys,
  planSecurityPriceTargets,
  planSecurityPriceUpload,
  validatePoalimSecurityPrices,
  type SecurityPriceRow,
  type SecurityPriceSource,
  type SecurityPriceTarget,
  type StoredSecurityPrice,
} from '../helpers/security-prices.helper.js';
import type {
  IDeletePoalimSecurityPriceHistoryQuery,
  IGetPoalimSecurityPricesByKeysAndDatesQuery,
  IGetPoalimSecurityPriceTargetFactsQuery,
  IUpsertPoalimSecurityPricesQuery,
} from '../types.js';

/** Rows per upsert statement: seven parameters each, well under the protocol limit. */
const UPSERT_CHUNK_SIZE = 1000;

const deletePoalimSecurityPriceHistory = sql<IDeletePoalimSecurityPriceHistoryQuery>`
  DELETE FROM accounter_schema.poalim_security_prices
  WHERE owner_id = $ownerId!
    AND source = 'HISTORY'
    AND security_key = ANY($securityKeys!)
  RETURNING
    security_key,
    to_char(price_date, 'YYYY-MM-DD') AS price_date,
    close_price::text AS close_price,
    currency_code,
    currency_divider::text AS currency_divider,
    source;
`;

const getPoalimSecurityPricesByKeysAndDates = sql<IGetPoalimSecurityPricesByKeysAndDatesQuery>`
  SELECT
    p.security_key,
    to_char(p.price_date, 'YYYY-MM-DD') AS price_date,
    p.close_price::text AS close_price,
    p.currency_code,
    p.currency_divider::text AS currency_divider,
    p.source
  FROM accounter_schema.poalim_security_prices p
  INNER JOIN unnest($securityKeys::text[], $priceDates::date[]) AS u(security_key, price_date)
    ON u.security_key = p.security_key
    AND u.price_date = p.price_date
  WHERE p.owner_id = $ownerId!
  FOR UPDATE OF p;
`;

/**
 * The WHERE on the conflict branch repeats the precedence rule in the database, so a last known
 * price never overwrites a history close even when a concurrent upload stored it in between.
 */
const upsertPoalimSecurityPrices = sql<IUpsertPoalimSecurityPricesQuery>`
  INSERT INTO accounter_schema.poalim_security_prices (
    owner_id,
    security_key,
    price_date,
    close_price,
    currency_code,
    currency_divider,
    source
  )
  VALUES $$prices(
    ownerId,
    securityKey,
    priceDate,
    closePrice,
    currencyCode,
    currencyDivider,
    source
  )
  ON CONFLICT (owner_id, security_key, price_date) DO UPDATE
  SET
    close_price = EXCLUDED.close_price,
    currency_code = EXCLUDED.currency_code,
    currency_divider = EXCLUDED.currency_divider,
    source = EXCLUDED.source,
    fetched_at = now(),
    updated_at = now()
  WHERE NOT (
    accounter_schema.poalim_security_prices.source = 'HISTORY'
    AND EXCLUDED.source = 'LAST_KNOWN'
  );
`;

/**
 * One row per security key of the owner, from its executions and from the portfolio listing,
 * with the dates the targets are planned from. Dates come back as text so no time zone touches
 * them.
 */
const getPoalimSecurityPriceTargetFacts = sql<IGetPoalimSecurityPriceTargetFactsQuery>`
  WITH keys AS (
    SELECT security AS security_key
    FROM accounter_schema.poalim_securities_transactions
    WHERE owner_id = $ownerId!
    UNION
    SELECT security_key
    FROM accounter_schema.poalim_securities
    WHERE owner_id = $ownerId!
  ),
  first_trades AS (
    SELECT security AS security_key, MIN(trade_date) AS first_trade_date
    FROM accounter_schema.poalim_securities_transactions
    WHERE owner_id = $ownerId!
    GROUP BY security
  ),
  first_day AS (
    SELECT t.security AS security_key, array_agg(DISTINCT t.trade_type) AS trade_types
    FROM accounter_schema.poalim_securities_transactions t
    INNER JOIN first_trades f
      ON f.security_key = t.security
      AND f.first_trade_date = t.trade_date
    WHERE t.owner_id = $ownerId!
    GROUP BY t.security
  ),
  sightings AS (
    SELECT security_key, MIN(as_of_date) AS first_seen_at
    FROM accounter_schema.poalim_securities
    WHERE owner_id = $ownerId!
    GROUP BY security_key
  ),
  history AS (
    SELECT security_key, MAX(price_date) AS latest_history_date
    FROM accounter_schema.poalim_security_prices
    WHERE owner_id = $ownerId!
      AND source = 'HISTORY'
    GROUP BY security_key
  )
  SELECT
    k.security_key,
    to_char(f.first_trade_date, 'YYYY-MM-DD') AS first_trade_date,
    d.trade_types AS first_day_trade_types,
    to_char(s.first_seen_at AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM-DD') AS first_seen_date,
    to_char(h.latest_history_date, 'YYYY-MM-DD') AS latest_history_date
  FROM keys k
  LEFT JOIN first_trades f ON f.security_key = k.security_key
  LEFT JOIN first_day d ON d.security_key = k.security_key
  LEFT JOIN sightings s ON s.security_key = k.security_key
  LEFT JOIN history h ON h.security_key = k.security_key
  ORDER BY k.security_key;
`;

type StoredPriceRow = {
  security_key: string;
  price_date: string | null;
  close_price: string | null;
  currency_code: string | null;
  currency_divider: string | null;
  source: string;
};

const toStoredPrice = (row: StoredPriceRow): StoredSecurityPrice => ({
  securityKey: row.security_key,
  priceDate: row.price_date as TimelessDateString,
  closePrice: row.close_price ?? '',
  currencyCode: row.currency_code,
  currencyDivider: row.currency_divider,
  source: row.source as SecurityPriceSource,
});

/**
 * Market prices of securities, scraped from Bank Hapoalim, per owner, security and date. See the
 * `poalim_security_prices` migration for what a row holds.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PoalimSecurityPricesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private authContextProvider: AuthContextProvider,
  ) {}

  private async getOwnerId(operation: string): Promise<string> {
    const authContext = await this.authContextProvider.getAuthContext();
    const ownerId = authContext?.tenant.businessId;
    if (!ownerId) {
      // owner_id is NOT NULL and drives the RLS WITH CHECK clause: without a tenant context
      // the write would fail deep inside Postgres with an opaque error.
      throw new GraphQLError(`Cannot ${operation}: no business context found in the auth context`, {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return ownerId;
  }

  /**
   * Stores prices, in one transaction.
   *
   * - Upserts on owner, key and date. A HISTORY close overwrites a LAST_KNOWN price for the same
   *   date; a LAST_KNOWN price never overwrites a HISTORY close.
   * - A HISTORY close that differs from the stored HISTORY close of the same date is applied, and
   *   its key reported in `rewrittenSecurityKeys`: the bank rewrote that security's history.
   * - For each key in `replaceSecurityKeys`, the stored HISTORY closes are deleted first, so a
   *   full series can be uploaded again after a rewrite. LAST_KNOWN prices are kept.
   */
  async uploadPoalimSecurityPrices(
    prices: readonly PoalimSecurityPriceInput[],
    replaceSecurityKeys?: readonly string[] | null,
  ): Promise<PoalimSecurityPriceUploadResult> {
    const rows = validatePoalimSecurityPrices(prices);
    const replaceKeys = normaliseReplaceSecurityKeys(replaceSecurityKeys);
    if (rows.length === 0 && replaceKeys.length === 0) {
      return { inserted: 0, updated: 0, unchanged: 0, removed: 0, rewrittenSecurityKeys: [] };
    }

    const ownerId = await this.getOwnerId('upload Poalim security prices');

    const plan = await this.db.transaction(async client => {
      const deleted =
        replaceKeys.length === 0
          ? []
          : (
              await deletePoalimSecurityPriceHistory.run(
                { ownerId, securityKeys: replaceKeys },
                client,
              )
            ).map(toStoredPrice);

      const current = await this.getStoredPrices(ownerId, rows, client);

      const plan = planSecurityPriceUpload({
        rows,
        before: [...deleted, ...current],
        current,
        deleted,
        replaceSecurityKeys: replaceKeys,
      });

      for (const batch of chunk(plan.writes, UPSERT_CHUNK_SIZE)) {
        await upsertPoalimSecurityPrices.run(
          {
            prices: batch.map(row => ({
              ownerId,
              securityKey: row.securityKey,
              priceDate: row.priceDate,
              closePrice: row.closePrice,
              currencyCode: row.currencyCode,
              currencyDivider: row.currencyDivider,
              source: row.source,
            })),
          },
          client,
        );
      }

      return plan;
    });

    return {
      inserted: plan.inserted,
      updated: plan.updated,
      unchanged: plan.unchanged,
      removed: plan.removed,
      rewrittenSecurityKeys: plan.rewrittenSecurityKeys,
    };
  }

  /** The stored prices for the keys and dates of `rows`, locked until the transaction ends. */
  private async getStoredPrices(
    ownerId: string,
    rows: readonly SecurityPriceRow[],
    client: PoolClient,
  ): Promise<StoredSecurityPrice[]> {
    const stored: StoredSecurityPrice[] = [];
    for (const batch of chunk(rows, UPSERT_CHUNK_SIZE)) {
      const found = await getPoalimSecurityPricesByKeysAndDates.run(
        {
          ownerId,
          securityKeys: batch.map(row => row.securityKey),
          priceDates: batch.map(row => row.priceDate),
        },
        client,
      );
      stored.push(...found.map(toStoredPrice));
    }
    return stored;
  }

  /**
   * The securities the scraper should fetch prices for, and the date to fetch each from.
   *
   * Deliberately broad: every key the owner ever traded or held, sold ones included. That costs
   * one bank request per key per run. Narrowing it to what the bank reports as held waits for a
   * stored holdings snapshot.
   */
  async getPoalimSecurityPriceTargets(): Promise<SecurityPriceTarget[]> {
    const ownerId = await this.getOwnerId('list Poalim security price targets');
    const facts = await getPoalimSecurityPriceTargetFacts.run({ ownerId }, this.db);
    return planSecurityPriceTargets(
      facts.map(fact => ({
        securityKey: fact.security_key as string,
        firstTradeDate: fact.first_trade_date as TimelessDateString | null,
        firstDayTradeTypes: fact.first_day_trade_types,
        firstSeenDate: fact.first_seen_date as TimelessDateString | null,
        latestHistoryDate: fact.latest_history_date as TimelessDateString | null,
      })),
    );
  }
}
