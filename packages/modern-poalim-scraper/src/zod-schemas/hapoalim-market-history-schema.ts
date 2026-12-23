import { z } from 'zod';
import { mytradeTimestamp, mytradeTradingDay, xmlJsonList } from './xml-json-list.js';

/**
 * One trading day of a security, from the "mytrade" `market/history` API (`History.Entry[]`).
 * Only completed days come back: today's unfinished day is never included. Each security keeps
 * its own exchange's calendar, so the days present differ between securities.
 *
 * What the prices mean (the scraper stores nothing, this is for readers downstream):
 * - `OrgLockRate` is the day's close. For Tel Aviv securities it is the price that really traded.
 *   For foreign securities the bank rewrites the whole history after a split, so there even
 *   `OrgLockRate` is split-adjusted.
 * - `LockRate` is `OrgLockRate` × `ExMultiplier`, adjusted backwards for dividends and splits.
 * - `AvgRate` and `CloseRate` are not reliable: `AvgRate` has been seen as a constant for foreign
 *   securities, and `CloseRate` is 0 for indexes and funds.
 *
 * The row is strict, so a field the bank adds or drops fails validation and gets noticed.
 */
const PoalimMarketHistoryEntryStrictSchema = z.strictObject({
  /** The trading day in its date part, e.g. `2024-01-15T00:00:00.0000000+02:00`. */
  Date: mytradeTimestamp,
  BaseRate: z.number(),
  LockRate: z.number(),
  PercentChange: z.number(),
  OpeningRate: z.number(),
  DailyHigh: z.number(),
  DailyLow: z.number(),
  TradingValue: z.number(),
  DailyNIS: z.number(),
  Turnover: z.number(),
  ExMultiplier: z.number(),
  OrgLockRate: z.number(),
  RedemptionRate: z.number(),
  ExDelta: z.number(),
  CloseVolume: z.number(),
  CloseRate: z.number(),
  RedemptionPercentChange: z.number(),
  CreationRate: z.number(),
  CreationPercentChange: z.number(),
  DailyVolatility: z.number(),
  // The bank's own spelling.
  PeriodPrecentageChange: z.number(),
  /** Unused (see above). The bank leaves it out of some entries (seen Dec 2026). */
  AvgRate: z.number().optional(),
  Change: z.number(),
});

/**
 * A security's daily prices over a date range, from the "mytrade" `market/history` API: the
 * strict schema (see `two-tier.ts`). Keys prefixed with `-` are XML-to-JSON artifacts.
 *
 * The whole range comes back in one response: there is no paging and no cap. A range with no
 * trading days, or a security with no exchange history (bonds and non-traded funds), has no
 * `Entry` at all and zeros in the header numbers; that is normalised to `Entry: []`.
 */
export const HapoalimMarketHistoryStrictSchema = z.strictObject({
  History: z.strictObject({
    '-AsOfDate': z.string(),
    /** The security the history is for: the key the request asked for. */
    '-Key': z.string(),
    '-LastDayBaseRate': z.number(),
    '-LastDayLockRate': z.number(),
    '-FirstDayBaseRate': z.number(),
    '-FirstDayLockRate': z.number(),
    '-AverageNIS': z.number(),
    '-AverageTurnover': z.number(),
    '-Yield': z.number(),
    '-StandardDeviation': z.number(),
    Entry: xmlJsonList(PoalimMarketHistoryEntryStrictSchema),
  }),
});

/**
 * The fields of a history that callers use, checked; everything else is passed through as sent.
 * A response that passes this is usable even when the strict schema above failed.
 */
const PoalimMarketHistoryEntryCoreSchema = z.looseObject({
  /**
   * The trading day: the exchange's local midnight, read as its date part. Another time would
   * make the day ambiguous, so it makes the history unreadable (see `mytradeTradingDay`).
   */
  Date: mytradeTradingDay,
  /**
   * The day's close. Null is let through, so one such day does not cost the whole history (the
   * strict schema reports it): consumers skip an entry whose close is null.
   */
  OrgLockRate: z.number().nullable(),
});

/** The core schema of a `market/history` response (see `two-tier.ts`). */
export const HapoalimMarketHistoryCoreSchema = z.looseObject({
  History: z.looseObject({
    '-Key': z.string(),
    Entry: xmlJsonList(PoalimMarketHistoryEntryCoreSchema),
  }),
});

/** A `market/history` response as `getSecurityPrices` returns it: core fields typed, the rest as sent. */
export type HapoalimMarketHistory = z.infer<typeof HapoalimMarketHistoryCoreSchema>;
export type PoalimMarketHistoryEntry = z.infer<typeof PoalimMarketHistoryEntryCoreSchema>;
/** A `market/history` response that passed the strict schema (`isValid: true`). */
export type HapoalimMarketHistoryStrict = z.infer<typeof HapoalimMarketHistoryStrictSchema>;
export type PoalimMarketHistoryEntryStrict = z.infer<typeof PoalimMarketHistoryEntryStrictSchema>;
