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
  type ExchangeRateConflict,
} from '../helpers/sync-exchange-rates.helper.js';
import type {
  IGetLatestExchangeRateDateQuery,
  IGetStoredExchangeRatesForSyncQuery,
  ITryLockExchangeRatesSyncQuery,
  IUpsertExchangeRatesQuery,
} from '../types.js';

const tryLockExchangeRatesSync = sql<ITryLockExchangeRatesSyncQuery>`
  SELECT pg_try_advisory_xact_lock(hashtext('accounter.exchange_rates_sync')) AS locked;
`;

const getLatestExchangeRateDate = sql<IGetLatestExchangeRateDateQuery>`
  SELECT max(exchange_date) AS latest_date
  FROM accounter_schema.exchange_rates;
`;

const getStoredExchangeRatesForSync = sql<IGetStoredExchangeRatesForSyncQuery>`
  SELECT exchange_date, usd, eur, gbp, cad, jpy, aud, sek
  FROM accounter_schema.exchange_rates
  WHERE exchange_date BETWEEN $fromDate! AND $toDate!;
`;

// Only NULL columns are filled: a stored value that differs is kept (see planExchangeRateWrites)
const upsertExchangeRates = sql<IUpsertExchangeRatesQuery>`
  INSERT INTO accounter_schema.exchange_rates (exchange_date, usd, eur, gbp, cad, jpy, aud, sek)
  VALUES $$rates(exchangeDate, usd, eur, gbp, cad, jpy, aud, sek)
  ON CONFLICT (exchange_date) DO UPDATE SET
    usd = COALESCE(exchange_rates.usd, EXCLUDED.usd),
    eur = COALESCE(exchange_rates.eur, EXCLUDED.eur),
    gbp = COALESCE(exchange_rates.gbp, EXCLUDED.gbp),
    cad = COALESCE(exchange_rates.cad, EXCLUDED.cad),
    jpy = COALESCE(exchange_rates.jpy, EXCLUDED.jpy),
    aud = COALESCE(exchange_rates.aud, EXCLUDED.aud),
    sek = COALESCE(exchange_rates.sek, EXCLUDED.sek)
  WHERE (exchange_rates.usd IS NULL AND EXCLUDED.usd IS NOT NULL)
    OR (exchange_rates.eur IS NULL AND EXCLUDED.eur IS NOT NULL)
    OR (exchange_rates.gbp IS NULL AND EXCLUDED.gbp IS NOT NULL)
    OR (exchange_rates.cad IS NULL AND EXCLUDED.cad IS NOT NULL)
    OR (exchange_rates.jpy IS NULL AND EXCLUDED.jpy IS NOT NULL)
    OR (exchange_rates.aud IS NULL AND EXCLUDED.aud IS NOT NULL)
    OR (exchange_rates.sek IS NULL AND EXCLUDED.sek IS NOT NULL)
  RETURNING exchange_date, (xmax = 0) AS "inserted!";
`;

export type ExchangeRatesSyncResult = {
  /** First date fetched from BOI */
  fromDate: TimelessDateString;
  /** New dates stored */
  inserted: number;
  /** Stored dates that had NULL currencies filled */
  updated: number;
  /** Stored values that differ from BOI's; they are kept and logged */
  conflicts: ExchangeRateConflict[];
  /** True when another instance holds the sync lock */
  skipped: boolean;
};

/**
 * Pulls Bank of Israel representative exchange rates into the global `exchange_rates` table.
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
      await getLatestExchangeRateDate.run(undefined, this.dbProvider);
    const fromDate = options.full
      ? EXCHANGE_RATES_BACKFILL_START
      : exchangeRatesSyncStart(latestDate as TimelessDateString | null);
    const rows = buildExchangeRateRows(await this.boiClient.fetchRates(fromDate), today);

    const result: ExchangeRatesSyncResult = {
      fromDate,
      inserted: 0,
      updated: 0,
      conflicts: [],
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
      const { writes, conflicts } = planExchangeRateWrites(
        rows,
        stored.map(row => ({ ...row, exchange_date: row.exchange_date as TimelessDateString })),
      );
      result.conflicts = conflicts;

      if (writes.length > 0) {
        const upserted = await upsertExchangeRates.run({ rates: writes }, client);
        for (const row of upserted) {
          if (row.inserted) {
            result.inserted++;
          } else {
            result.updated++;
          }
        }
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      release();
    }

    if (result.conflicts.length > 0) {
      // BOI does not revise published rates, so a stored value that differs is worth a look
      console.warn(
        `[exchange-rates-sync] ${result.conflicts.length} stored rate(s) differ from Bank of Israel's and were kept`,
        result.conflicts,
      );
    }
    return result;
  }
}
