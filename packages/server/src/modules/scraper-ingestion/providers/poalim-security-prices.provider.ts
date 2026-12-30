import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type {
  PoalimSecurityPriceInput,
  PoalimSecurityPriceRestatement,
  PoalimSecurityPriceRestatementInput,
  PoalimSecurityPricesApplyResult,
  PoalimSecurityPriceUploadResult,
} from '../../../__generated__/types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  chunk,
  ownerHistoryStartOf,
  planSecurityPriceApply,
  planSecurityPriceTargets,
  planSecurityPriceUpload,
  restatementFetchFromOf,
  validatePoalimSecurityPriceRestatements,
  validatePoalimSecurityPrices,
  type NewSecurityPriceRestatement,
  type SecurityPriceChange,
  type SecurityPriceRow,
  type SecurityPriceSource,
  type SecurityPriceTarget,
  type SecurityPriceTargetFacts,
  type StoredSecurityPrice,
} from '../helpers/security-prices.helper.js';
import type {
  ICloseOpenPoalimSecurityPriceRestatementsQuery,
  IConfirmPoalimSecurityPricesQuery,
  IDeletePoalimSecurityPriceHistoryThroughQuery,
  IGetNewestPoalimSecurityPriceRestatementsQuery,
  IGetOpenPoalimSecurityPriceRestatementsQuery,
  IGetPoalimSecurityPriceRestatementsByKeysQuery,
  IGetPoalimSecurityPricesByKeysAndDatesQuery,
  IGetPoalimSecurityPricesByKeysQuery,
  IGetPoalimSecurityPriceTargetFactsQuery,
  IInsertPoalimSecurityPriceRestatementsQuery,
  ILockPoalimSecurityPricesOfOwnerQuery,
  IMarkPoalimSecurityPriceRestatementsRedetectedQuery,
  IUpsertPoalimSecurityPricesQuery,
} from '../types.js';

/** Rows per statement: nine parameters each in the upsert, well under the protocol limit. */
const CHUNK_SIZE = 1000;

/**
 * Serialises the price uploads and applies of one owner for the rest of the transaction. Row
 * locks cannot do it: an upload decides on rows that may not exist yet, so two concurrent uploads
 * of the same key and date would both see nothing, miscount, and miss a rewrite between them.
 *
 * Returns the time the lock was taken. Every timestamp a mutation writes (`fetched_at` and the
 * detection and apply times) is that value, not `now()`: `now()` is the start of the
 * transaction, taken before the lock, so a transaction that began first but got the lock second
 * would record its restatement as older than one recorded before it. Taken under a per-owner lock,
 * the lock time only grows. As text, so no microsecond is lost on the way back to the database.
 * MATERIALIZED makes the lock run before the clock is read.
 */
const lockPoalimSecurityPricesOfOwner = sql<ILockPoalimSecurityPricesOfOwnerQuery>`
  WITH owner_lock AS MATERIALIZED (
    SELECT pg_advisory_xact_lock(hashtext('poalim_security_prices:' || $ownerId!::text))
  )
  SELECT clock_timestamp()::text AS locked_at
  FROM owner_lock;
`;

const getPoalimSecurityPricesByKeysAndDates = sql<IGetPoalimSecurityPricesByKeysAndDatesQuery>`
  SELECT
    p.security_key,
    to_char(p.price_date, 'YYYY-MM-DD') AS price_date,
    p.close_price::text AS close_price,
    p.currency_code,
    p.currency_divider::text AS currency_divider,
    p.source,
    p.basis_restatement_id
  FROM accounter_schema.poalim_security_prices p
  INNER JOIN unnest($securityKeys::text[], $priceDates::date[]) AS u(security_key, price_date)
    ON u.security_key = p.security_key
    AND u.price_date = p.price_date
  WHERE p.owner_id = $ownerId!;
`;

const getPoalimSecurityPricesByKeys = sql<IGetPoalimSecurityPricesByKeysQuery>`
  SELECT
    security_key,
    to_char(price_date, 'YYYY-MM-DD') AS price_date,
    close_price::text AS close_price,
    currency_code,
    currency_divider::text AS currency_divider,
    source,
    basis_restatement_id
  FROM accounter_schema.poalim_security_prices
  WHERE owner_id = $ownerId!
    AND security_key = ANY($securityKeys!);
`;

/** The stored HISTORY closes of each key up to a date: later ones are kept. */
const deletePoalimSecurityPriceHistoryThrough = sql<IDeletePoalimSecurityPriceHistoryThroughQuery>`
  DELETE FROM accounter_schema.poalim_security_prices p
  USING unnest($securityKeys::text[], $lastDates::date[]) AS u(security_key, last_date)
  WHERE p.owner_id = $ownerId!
    AND p.source = 'HISTORY'
    AND p.security_key = u.security_key
    AND p.price_date <= u.last_date;
`;

/**
 * Every write records the basis it was written under. The WHERE on the conflict branch repeats in
 * the database what the plan already decided under the owner lock: a stored HISTORY close is
 * never overwritten by a LAST_KNOWN price, nor by a different close. An apply deletes the closes
 * of its securities before it writes.
 */
const upsertPoalimSecurityPrices = sql<IUpsertPoalimSecurityPricesQuery>`
  INSERT INTO accounter_schema.poalim_security_prices (
    owner_id,
    security_key,
    price_date,
    close_price,
    currency_code,
    currency_divider,
    source,
    basis_restatement_id,
    fetched_at
  )
  VALUES $$prices(
    ownerId!,
    securityKey!,
    priceDate!,
    closePrice!,
    currencyCode,
    currencyDivider,
    source!,
    basisRestatementId,
    fetchedAt
  )
  ON CONFLICT (owner_id, security_key, price_date) DO UPDATE
  SET
    close_price = EXCLUDED.close_price,
    currency_code = EXCLUDED.currency_code,
    currency_divider = EXCLUDED.currency_divider,
    source = EXCLUDED.source,
    basis_restatement_id = EXCLUDED.basis_restatement_id,
    fetched_at = EXCLUDED.fetched_at,
    updated_at = now()
  WHERE NOT (
    accounter_schema.poalim_security_prices.source = 'HISTORY'
    AND (
      EXCLUDED.source = 'LAST_KNOWN'
      OR accounter_schema.poalim_security_prices.close_price <> EXCLUDED.close_price
    )
  );
`;

/**
 * Stored prices an upload sent again with the same value: the bank confirmed them, so only
 * fetched_at moves. The basis stays, and updated_at too, since the row did not change.
 */
const confirmPoalimSecurityPrices = sql<IConfirmPoalimSecurityPricesQuery>`
  UPDATE accounter_schema.poalim_security_prices p
  SET fetched_at = $lockedAt!::timestamptz
  FROM unnest($securityKeys::text[], $priceDates::date[]) AS u(security_key, price_date)
  WHERE p.owner_id = $ownerId!
    AND p.security_key = u.security_key
    AND p.price_date = u.price_date;
`;

const insertPoalimSecurityPriceRestatements = sql<IInsertPoalimSecurityPriceRestatementsQuery>`
  INSERT INTO accounter_schema.poalim_security_price_restatements (
    owner_id,
    security_key,
    first_changed_date,
    last_changed_date,
    changed_count,
    implied_ratio,
    changes,
    first_detected_at,
    last_detected_at
  )
  VALUES $$restatements(
    ownerId!,
    securityKey!,
    firstChangedDate!,
    lastChangedDate!,
    changedCount!,
    impliedRatio,
    changes!,
    firstDetectedAt,
    lastDetectedAt
  )
  RETURNING id, security_key;
`;

/** Open restatements detected again: only their last detection time moves. */
const markPoalimSecurityPriceRestatementsRedetected = sql<IMarkPoalimSecurityPriceRestatementsRedetectedQuery>`
  UPDATE accounter_schema.poalim_security_price_restatements
  SET last_detected_at = $lockedAt!::timestamptz, updated_at = now()
  WHERE owner_id = $ownerId!
    AND applied_at IS NULL
    AND security_key = ANY($securityKeys!)
  RETURNING id;
`;

/** The newest restatement of each key, open or applied: the basis a price is written under. */
const getNewestPoalimSecurityPriceRestatements = sql<IGetNewestPoalimSecurityPriceRestatementsQuery>`
  SELECT DISTINCT ON (security_key) id, security_key
  FROM accounter_schema.poalim_security_price_restatements
  WHERE owner_id = $ownerId!
    AND security_key = ANY($securityKeys!)
  ORDER BY security_key, first_detected_at DESC, id DESC;
`;

const getOpenPoalimSecurityPriceRestatements = sql<IGetOpenPoalimSecurityPriceRestatementsQuery>`
  SELECT
    id,
    security_key,
    first_detected_at,
    last_detected_at,
    to_char(first_changed_date, 'YYYY-MM-DD') AS first_changed_date,
    to_char(last_changed_date, 'YYYY-MM-DD') AS last_changed_date,
    changed_count,
    implied_ratio::text AS implied_ratio,
    changes
  FROM accounter_schema.poalim_security_price_restatements
  WHERE owner_id = $ownerId!
    AND applied_at IS NULL
  ORDER BY security_key, first_detected_at, id;
`;

/** Every restatement of the keys, open or applied, in detection order. */
const getPoalimSecurityPriceRestatementsByKeys = sql<IGetPoalimSecurityPriceRestatementsByKeysQuery>`
  SELECT id, security_key, applied_at IS NULL AS "open!"
  FROM accounter_schema.poalim_security_price_restatements
  WHERE owner_id = $ownerId!
    AND security_key = ANY($securityKeys!)
  ORDER BY security_key, first_detected_at, id;
`;

const closeOpenPoalimSecurityPriceRestatements = sql<ICloseOpenPoalimSecurityPriceRestatementsQuery>`
  UPDATE accounter_schema.poalim_security_price_restatements
  SET applied_at = $lockedAt!::timestamptz, updated_at = now()
  WHERE owner_id = $ownerId!
    AND applied_at IS NULL
    AND id = ANY($ids!)
  RETURNING id;
`;

/**
 * One row per security key of the owner, from its executions, the portfolio listing and its
 * stored prices, with the dates the targets and restatements are planned from. A key known only
 * from its stored prices is here so a restatement of it is offered from its oldest stored close;
 * it is not a fetch target. Dates come back as text so no time zone touches them.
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
    UNION
    SELECT security_key
    FROM accounter_schema.poalim_security_prices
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
    SELECT
      security_key,
      MIN(price_date) AS earliest_history_date,
      MAX(price_date) AS latest_history_date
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
    to_char(h.earliest_history_date, 'YYYY-MM-DD') AS earliest_history_date,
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
  basis_restatement_id: string | null;
};

const toStoredPrice = (row: StoredPriceRow): StoredSecurityPrice => {
  // Both columns are NOT NULL: a null here is a broken query, never a price to compare with.
  if (row.close_price == null || row.price_date == null) {
    throw new Error(
      `Stored price of security ${row.security_key} came back without a date or close price`,
    );
  }
  return {
    securityKey: row.security_key,
    priceDate: row.price_date as TimelessDateString,
    closePrice: row.close_price,
    currencyCode: row.currency_code,
    currencyDivider: row.currency_divider,
    source: row.source as SecurityPriceSource,
    basisRestatementId: row.basis_restatement_id,
  };
};

/**
 * Market prices of securities, scraped from Bank Hapoalim, per owner, security and date, and the
 * rewrites of their history the bank sends. See the `poalim_security_prices` migration.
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
   * Stores prices, in one transaction, one upload of an owner at a time (an advisory lock).
   *
   * - Upserts on owner, key and date. A HISTORY close overwrites a LAST_KNOWN price for the same
   *   date; a LAST_KNOWN price never overwrites a HISTORY close.
   * - A HISTORY close that differs from the stored HISTORY close of the same date is never
   *   written: the bank rewrote that security's history, and the user decides. Differing closes
   *   stored under the security's newest restatement (or under none, if it has none) make a new
   *   restatement; differing closes stored under an older one, kept when the user skipped, only
   *   detect its open restatements again.
   * - Restatements are detected and recorded first. Every price written then records the
   *   security's newest restatement as its basis, including one this upload recorded.
   * - A stored price sent again with the same value is confirmed: only its `fetched_at` moves.
   *   A held-back close keeps its old `fetched_at`.
   * - Returns every open restatement of the owner, not only those this upload found: after a
   *   skip, later uploads compare with prices written after the rewrite and find nothing.
   *
   * Every timestamp it writes is the time the owner lock was taken, so a price written by the
   * upload that detected a restatement carries its detection time as `fetched_at`.
   */
  async uploadPoalimSecurityPrices(
    prices: readonly PoalimSecurityPriceInput[],
  ): Promise<PoalimSecurityPriceUploadResult> {
    const rows = validatePoalimSecurityPrices(prices);
    const ownerId = await this.getOwnerId('upload Poalim security prices');
    const securityKeys = [...new Set(rows.map(row => row.securityKey))];

    return this.db.transaction(async client => {
      const lockedAt = await this.lockOwner(ownerId, client);

      const stored = await this.getStoredPricesByKeysAndDates(ownerId, rows, client);
      const newestRestatementIds = await this.getNewestRestatementIds(
        ownerId,
        securityKeys,
        client,
      );
      const plan = planSecurityPriceUpload({ rows, stored, newestRestatementIds });

      if (plan.redetectedSecurityKeys.length > 0) {
        await markPoalimSecurityPriceRestatementsRedetected.run(
          { ownerId, securityKeys: plan.redetectedSecurityKeys, lockedAt },
          client,
        );
      }
      const created = await this.insertRestatements(
        ownerId,
        plan.newRestatements,
        lockedAt,
        client,
      );
      for (const restatement of created) {
        newestRestatementIds.set(restatement.securityKey, restatement.id);
      }
      await this.upsertPrices(ownerId, plan.writes, newestRestatementIds, lockedAt, client);
      for (const batch of chunk(plan.confirmed, CHUNK_SIZE)) {
        await confirmPoalimSecurityPrices.run(
          {
            ownerId,
            securityKeys: batch.map(row => row.securityKey),
            priceDates: batch.map(row => row.priceDate),
            lockedAt,
          },
          client,
        );
      }

      return {
        inserted: plan.inserted,
        updated: plan.updated,
        unchanged: plan.unchanged,
        pendingRestatements: await this.getOpenRestatements(ownerId, client),
      };
    });
  }

  /**
   * Applies restatements the user approved, in one transaction, under the same lock as uploads.
   *
   * For each key, its stored HISTORY closes up to the last given date are deleted and the given
   * closes are written, tagged with the restatement the apply is based on. Later stored closes,
   * which an upload stored while the history was being fetched, are kept. Its LAST_KNOWN prices
   * are kept, except where a given close has the same date. Its open restatements up to and
   * including that one are then closed.
   *
   * Refused: a key listed twice, a price of another key, a key with no prices or with a
   * LAST_KNOWN price, a restatement that is not an open one of its key, a key with a newer
   * restatement than the one the apply is based on, and a history starting after the oldest
   * stored close.
   */
  async applyPoalimSecurityPriceRestatements(
    restatements: readonly PoalimSecurityPriceRestatementInput[],
  ): Promise<PoalimSecurityPricesApplyResult> {
    const { requests, rows } = validatePoalimSecurityPriceRestatements(restatements);
    if (requests.length === 0) {
      return { inserted: 0, updated: 0, unchanged: 0, removed: 0 };
    }

    const ownerId = await this.getOwnerId('apply Poalim security price restatements');
    const securityKeys = requests.map(request => request.securityKey);

    return this.db.transaction(async client => {
      const lockedAt = await this.lockOwner(ownerId, client);

      // Read under the lock, so no upload or other apply records or closes one meanwhile.
      const recorded = (
        await getPoalimSecurityPriceRestatementsByKeys.run({ ownerId, securityKeys }, client)
      ).map(record => ({
        id: record.id,
        securityKey: record.security_key,
        open: record.open === true,
      }));
      const stored = (
        await getPoalimSecurityPricesByKeys.run({ ownerId, securityKeys }, client)
      ).map(toStoredPrice);
      const plan = planSecurityPriceApply({ requests, rows, recorded, stored });

      await deletePoalimSecurityPriceHistoryThrough.run(
        {
          ownerId,
          securityKeys: plan.deleteThrough.map(({ securityKey }) => securityKey),
          lastDates: plan.deleteThrough.map(({ lastDate }) => lastDate),
        },
        client,
      );
      await this.upsertPrices(ownerId, plan.writes, plan.basisRestatementIds, lockedAt, client);
      await closeOpenPoalimSecurityPriceRestatements.run(
        { ownerId, ids: plan.closeRestatementIds, lockedAt },
        client,
      );

      return {
        inserted: plan.inserted,
        updated: plan.updated,
        unchanged: plan.unchanged,
        removed: plan.removed,
      };
    });
  }

  /** Takes the owner's lock, and returns the time it was taken, as text. */
  private async lockOwner(ownerId: string, client: PoolClient): Promise<string> {
    const [lock] = await lockPoalimSecurityPricesOfOwner.run({ ownerId }, client);
    if (!lock?.locked_at) {
      throw new Error('The owner lock of Poalim security prices returned no time');
    }
    return lock.locked_at;
  }

  /** The newest restatement of each key that has one, open or applied. */
  private async getNewestRestatementIds(
    ownerId: string,
    securityKeys: string[],
    client: PoolClient,
  ): Promise<Map<string, string>> {
    if (securityKeys.length === 0) {
      return new Map();
    }
    const newest = await getNewestPoalimSecurityPriceRestatements.run(
      { ownerId, securityKeys },
      client,
    );
    return new Map(newest.map(record => [record.security_key, record.id]));
  }

  /** The stored prices for the keys and dates of `rows`. */
  private async getStoredPricesByKeysAndDates(
    ownerId: string,
    rows: readonly SecurityPriceRow[],
    client: PoolClient,
  ): Promise<StoredSecurityPrice[]> {
    const stored: StoredSecurityPrice[] = [];
    for (const batch of chunk(rows, CHUNK_SIZE)) {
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
   * Writes the rows, each under the newest restatement of its security, if it has one, and
   * fetched at the lock time.
   */
  private async upsertPrices(
    ownerId: string,
    rows: readonly SecurityPriceRow[],
    newestRestatementIds: ReadonlyMap<string, string>,
    lockedAt: string,
    client: PoolClient,
  ): Promise<void> {
    for (const batch of chunk(rows, CHUNK_SIZE)) {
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
            basisRestatementId: newestRestatementIds.get(row.securityKey) ?? null,
            fetchedAt: lockedAt,
          })),
        },
        client,
      );
    }
  }

  /** Records new rewrites, detected at the lock time, and returns the id of each by its security. */
  private async insertRestatements(
    ownerId: string,
    restatements: readonly NewSecurityPriceRestatement[],
    lockedAt: string,
    client: PoolClient,
  ): Promise<{ id: string; securityKey: string }[]> {
    if (restatements.length === 0) {
      return [];
    }
    const created = await insertPoalimSecurityPriceRestatements.run(
      {
        restatements: restatements.map(restatement => ({
          ownerId,
          securityKey: restatement.securityKey,
          firstChangedDate: restatement.firstChangedDate,
          lastChangedDate: restatement.lastChangedDate,
          changedCount: restatement.changedCount,
          impliedRatio: restatement.impliedRatio,
          // As text: node-postgres would send a JS array as a Postgres array, not as JSON.
          changes: JSON.stringify(restatement.changes),
          firstDetectedAt: lockedAt,
          lastDetectedAt: lockedAt,
        })),
      },
      client,
    );
    return created.map(record => ({ id: record.id, securityKey: record.security_key }));
  }

  /** Every open restatement of the owner, with the date to fetch its security's full history from. */
  private async getOpenRestatements(
    ownerId: string,
    client: PoolClient,
  ): Promise<PoalimSecurityPriceRestatement[]> {
    const open = await getOpenPoalimSecurityPriceRestatements.run({ ownerId }, client);
    if (open.length === 0) {
      return [];
    }

    const facts = await this.getTargetFacts(ownerId, client);
    const factsByKey = new Map(facts.map(fact => [fact.securityKey, fact]));
    const ownerHistoryStart = ownerHistoryStartOf(facts);

    return open.map(record => ({
      id: record.id,
      securityKey: record.security_key,
      firstDetectedAt: record.first_detected_at,
      lastDetectedAt: record.last_detected_at,
      lastChangedDate: record.last_changed_date as TimelessDateString,
      fetchFrom: restatementFetchFromOf({
        fact: factsByKey.get(record.security_key),
        ownerHistoryStart,
        firstChangedDate: record.first_changed_date as TimelessDateString,
      }),
      impliedRatio: record.implied_ratio === null ? null : Number(record.implied_ratio),
      changedCount: record.changed_count,
      changes: record.changes as SecurityPriceChange[],
    }));
  }

  private async getTargetFacts(
    ownerId: string,
    client?: PoolClient,
  ): Promise<SecurityPriceTargetFacts[]> {
    const facts = await getPoalimSecurityPriceTargetFacts.run({ ownerId }, client ?? this.db);
    return facts.map(fact => ({
      securityKey: fact.security_key as string,
      firstTradeDate: fact.first_trade_date as TimelessDateString | null,
      firstDayTradeTypes: fact.first_day_trade_types,
      firstSeenDate: fact.first_seen_date as TimelessDateString | null,
      earliestHistoryDate: fact.earliest_history_date as TimelessDateString | null,
      latestHistoryDate: fact.latest_history_date as TimelessDateString | null,
    }));
  }

  /**
   * The securities the scraper should fetch prices for, and the date to fetch each from.
   *
   * Deliberately broad: every key the owner ever traded or held, sold ones included. That costs
   * one bank request per key per run. Narrowing it to what the bank reports as held waits for a
   * stored holdings snapshot. A key known only from its stored prices is not a target: a
   * restatement of it is fetched from the pending restatements instead.
   */
  async getPoalimSecurityPriceTargets(): Promise<SecurityPriceTarget[]> {
    const ownerId = await this.getOwnerId('list Poalim security price targets');
    return planSecurityPriceTargets(await this.getTargetFacts(ownerId));
  }
}
