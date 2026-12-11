import { z } from 'zod';
import {
  isMytradeNoDate,
  mytradeDate,
  mytradeTimestamp,
  xmlJsonList,
  xmlJsonListOfReadable,
} from './xml-json-list.js';

/**
 * The fields the scraper asks `market/table/page` for. The response carries exactly these (those
 * the security has), so the row schema below lists the same set.
 */
export const MARKET_TABLE_FIELDS = [
  'LastKnownRate',
  'LastKnownRateDate',
  'CurrencyDivider',
  'CurrencyCode',
  'ItemType',
] as const;

/** A time other than the exchange's midnight (`00:00:00`/`00:00:01`), at a zero UTC offset. */
const INTRADAY_AT_UTC = /T(?!00:00:0[01])\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]00:00)$/;

/**
 * The latest known price of one security, from the "mytrade" `market/table/page` API
 * (`Table.Security[]`).
 *
 * Every requested field is optional: a delisted or unknown key comes back with `-Key` alone, and
 * an index has no divider or currency. The row is strict otherwise, so a field the bank starts
 * sending gets noticed.
 */
const PoalimMarketTableSecurityStrictSchema = z.strictObject({
  '-Key': z.string(),
  /** The latest price, in `CurrencyCode` divided by `CurrencyDivider`. */
  LastKnownRate: z.number().optional(),
  /**
   * When `LastKnownRate` was set; carries an intraday time while today is trading. The core reads
   * only its date part, so intraday prices are used. An intraday time at a zero offset is reported
   * here, though: it may mean the bank switched to UTC, which could move a price's day. Open item:
   * tighten after the first live run.
   *
   * The bank's "no date" (`0001-01-01T00:00:00.0000000`, see `isMytradeNoDate`) is its documented
   * way of saying the field has no value, not an API change: it passes, as if the field were
   * absent. This is the only field where it does; every other date refuses it.
   */
  LastKnownRateDate: z.preprocess(
    value => (isMytradeNoDate(value) ? undefined : value),
    mytradeTimestamp
      .refine(value => !INTRADAY_AT_UTC.test(value), {
        error: issue =>
          `last known rate time is at UTC offset 0; if the bank switched to UTC the day may be off (got ${String(issue.input)})`,
      })
      .optional(),
  ),
  /**
   * 1, or 100 when the price is quoted in hundredths of the currency (cents, pence, agorot) or in
   * percent of face value.
   */
  CurrencyDivider: z.number().optional(),
  /** e.g. `USD`, `EUR`, `GBP`. */
  CurrencyCode: z.string().optional(),
  /** Not useful to classify by: bonds have been seen as `Equity` too. */
  ItemType: z.string().optional(),
});

/**
 * Latest known prices for a set of securities, from the "mytrade" `market/table/page` API: the
 * strict schema (see `two-tier.ts`). Keys prefixed with `-` are XML-to-JSON artifacts. A lone
 * `Security` object is wrapped into an array, and a missing one becomes `[]`.
 */
export const HapoalimMarketTableStrictSchema = z.strictObject({
  Table: z.strictObject({
    '-AsOfDate': z.string(),
    '-Total': z.number(),
    Security: xmlJsonList(PoalimMarketTableSecurityStrictSchema),
  }),
});

/**
 * The fields of a latest-prices row that callers use, checked; everything else is passed through
 * as sent. The price fields may be absent (a delisted key or an index lacks them) or null: the
 * strict schema allows them only to be absent, so a null is reported, but it must not drop the
 * latest prices of the whole batch. Such a row has no latest price.
 */
const PoalimMarketTableSecurityCoreSchema = z.looseObject({
  '-Key': z.string(),
  LastKnownRate: z.number().nullish(),
  /** The bank's "no date" (`isMytradeNoDate`) reads as null: the row has no latest price. */
  LastKnownRateDate: z.preprocess(
    value => (isMytradeNoDate(value) ? null : value),
    mytradeDate.nullish(),
  ),
  CurrencyDivider: z.number().nullish(),
  CurrencyCode: z.string().nullish(),
});

/** The core schema of a `market/table/page` response (see `two-tier.ts`). */
export const HapoalimMarketTableCoreSchema = z.looseObject({
  Table: z.looseObject({
    /**
     * How many securities the batch holds; checked against the rows that came back. Unchecked
     * here: a missing or non-numeric count is a problem of the batch check, which keeps the data.
     */
    '-Total': z.unknown().optional(),
    /**
     * A row the core cannot read (a price of the wrong type, an impossible date) is dropped, and
     * the rest of the batch is kept: the batch check then reports its key as having no row, and
     * the strict tier reports why.
     */
    Security: xmlJsonListOfReadable(PoalimMarketTableSecurityCoreSchema),
  }),
});

/** A `market/table/page` response as `getSecurityPrices` returns it: core fields typed, the rest as sent. */
export type HapoalimMarketTable = z.infer<typeof HapoalimMarketTableCoreSchema>;
export type PoalimMarketTableSecurity = z.infer<typeof PoalimMarketTableSecurityCoreSchema>;
/** A `market/table/page` response that passed the strict schema (`isValid: true`). */
export type HapoalimMarketTableStrict = z.infer<typeof HapoalimMarketTableStrictSchema>;
export type PoalimMarketTableSecurityStrict = z.infer<typeof PoalimMarketTableSecurityStrictSchema>;
