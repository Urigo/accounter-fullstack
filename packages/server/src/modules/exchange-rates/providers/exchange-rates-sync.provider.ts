import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TENANT_TIMEZONE } from '../../../shared/constants.js';
import { instantToTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { BoiExchangeRatesClient } from '../../app-providers/boi-exchange-rates-client.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { holdConnection } from '../../app-providers/hold-connection.js';
import {
  buildExchangeRateRows,
  EXCHANGE_RATES_BACKFILL_START,
  exchangeRatesSyncStart,
  planExchangeRateWrites,
  type ExchangeRateRevision,
  type FiatExchangeRateRow,
} from '../helpers/sync-exchange-rates.helper.js';
import type {
  IGetLatestBoiExchangeRateDateQuery,
  IGetStoredExchangeRatesForSyncQuery,
  ITryLockExchangeRatesSyncQuery,
  IUpsertFiatExchangeRatesQuery,
} from '../types.js';

/** Rows per upsert statement; a full history is ~250k rows */
const UPSERT_CHUNK_SIZE = 10_000;

const tryLockExchangeRatesSync = sql<ITryLockExchangeRatesSyncQuery>`
  SELECT pg_try_advisory_xact_lock(hashtext('accounter.exchange_rates_sync')) AS locked;
`;

const getLatestBoiExchangeRateDate = sql<IGetLatestBoiExchangeRateDateQuery>`
  SELECT max(exchange_date) AS latest_date
  FROM accounter_schema.fiat_exchange_rates
  WHERE source = 'BOI';
`;

const getStoredExchangeRatesForSync = sql<IGetStoredExchangeRatesForSyncQuery>`
  SELECT exchange_date, currency, rate, source
  FROM accounter_schema.fiat_exchange_rates
  WHERE exchange_date BETWEEN $fromDate! AND $toDate!;
`;

// The trigger on fiat_exchange_rates keeps every replaced rate in fiat_exchange_rate_revisions
const upsertFiatExchangeRates = sql<IUpsertFiatExchangeRatesQuery>`
  INSERT INTO accounter_schema.fiat_exchange_rates
    (exchange_date, currency, rate, source, source_series, unit_mult)
  SELECT incoming.exchange_date, incoming.currency, incoming.rate, 'BOI', incoming.source_series,
    incoming.unit_mult
  FROM unnest(
    $exchangeDates!::date[],
    $currencies!::text[],
    $rates!::numeric[],
    $sourceSeries!::text[],
    $unitMults!::smallint[]
  ) AS incoming (exchange_date, currency, rate, source_series, unit_mult)
  ON CONFLICT (exchange_date, currency) DO UPDATE SET
    rate = EXCLUDED.rate,
    source = EXCLUDED.source,
    source_series = EXCLUDED.source_series,
    unit_mult = EXCLUDED.unit_mult,
    updated_at = now();
`;

function upsertParams(rows: readonly FiatExchangeRateRow[]) {
  return {
    exchangeDates: rows.map(row => row.exchangeDate),
    currencies: rows.map(row => row.currency),
    rates: rows.map(row => row.rate),
    sourceSeries: rows.map(row => row.sourceSeries),
    unitMults: rows.map(row => row.unitMult),
  };
}

export type ExchangeRatesSyncResult = {
  /** First date fetched from BOI */
  fromDate: TimelessDateString;
  /** New rates stored (one per date and currency) */
  inserted: number;
  /** Stored rates of another source (copied from the old table, uploaded) that BOI's confirmed */
  confirmed: number;
  /** Stored rates that differed from BOI's and were replaced; the previous values are kept */
  revisions: ExchangeRateRevision[];
  /** True when another instance holds the sync lock */
  skipped: boolean;
};

/**
 * Pulls every Bank of Israel representative exchange rate into the global `fiat_exchange_rates`
 * table, one row per date and currency.
 *
 * Runs both inside GraphQL (super-admin mutation) and outside DI (the server's scheduled job),
 * so it depends only on `DBProvider` and the BOI client.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class ExchangeRatesSyncProvider {
  constructor(
    private dbProvider: DBProvider,
    private boiClient: BoiExchangeRatesClient,
  ) {}

  /**
   * @param options.full - re-fetch from the backfill start (2010), to fill gaps in older history
   * @param options.now - the current instant, for tests
   */
  public async sync(
    options: { full?: boolean; now?: Date } = {},
  ): Promise<ExchangeRatesSyncResult> {
    const today = instantToTimelessDate(options.now ?? new Date(), TENANT_TIMEZONE);

    // Decide and fetch outside any transaction: a full BOI fetch takes seconds, and a pooled
    // connection must not sit idle-in-transaction meanwhile. The upsert is idempotent, so the
    // advisory lock only needs to guard the write phase below.
    const [{ latest_date: latestDate } = { latest_date: null }] =
      await getLatestBoiExchangeRateDate.run(undefined, this.dbProvider);
    const fromDate = options.full
      ? EXCHANGE_RATES_BACKFILL_START
      : exchangeRatesSyncStart(latestDate as TimelessDateString | null);
    const rows = buildExchangeRateRows(await this.boiClient.fetchRates(fromDate), today);

    const result: ExchangeRatesSyncResult = {
      fromDate,
      inserted: 0,
      confirmed: 0,
      revisions: [],
      skipped: false,
    };
    if (rows.length === 0) {
      return result;
    }

    const { client, release } = await holdConnection(this.dbProvider.pool);
    try {
      await client.query('BEGIN');
      const [{ locked } = { locked: false }] = await tryLockExchangeRatesSync.run(
        undefined,
        client,
      );
      if (!locked) {
        await client.query('ROLLBACK');
        return { ...result, skipped: true };
      }

      // Read stored rows under the lock, so a concurrent writer's rows are taken into account
      const stored = await getStoredExchangeRatesForSync.run(
        { fromDate: rows[0].exchangeDate, toDate: rows.at(-1)!.exchangeDate },
        client,
      );
      const { writes, inserted, confirmed, revisions } = planExchangeRateWrites(
        rows,
        stored.map(row => ({
          exchange_date: row.exchange_date as TimelessDateString,
          currency: row.currency,
          rate: row.rate,
          source: row.source,
        })),
      );
      for (let start = 0; start < writes.length; start += UPSERT_CHUNK_SIZE) {
        await upsertFiatExchangeRates.run(
          upsertParams(writes.slice(start, start + UPSERT_CHUNK_SIZE)),
          client,
        );
      }
      Object.assign(result, { inserted, confirmed, revisions });

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      release();
    }

    if (result.revisions.length > 0) {
      // Kept in fiat_exchange_rate_revisions as well; worth a look, as BOI rarely revises a rate
      console.warn(
        `[exchange-rates-sync] ${result.revisions.length} stored rate(s) differed from Bank of Israel's and were replaced`,
        result.revisions.slice(0, 50),
      );
    }
    return result;
  }
}
