import type { Currency } from '../../../shared/enums.js';
import { formatCurrency } from '../../../shared/helpers/amount.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
  maxTimelessDate,
  minTimelessDate,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { EodhdListing } from '../../app-providers/eodhd-client.js';
import { tryToSecurityTradeType } from './security-execution-enums.helper.js';
import { QUANTITY_DIRECTION, QUANTITY_EPSILON } from './security-position.helper.js';

/** A run of days, both ends included */
export type DateRange = { from: TimelessDateString; to: TimelessDateString };

export type HoldingExecution = {
  trade_date: TimelessDateString;
  trade_type: string;
  nv: string | number | null;
};

/**
 * How many days before a held period to ask prices from. A period that starts on a weekend or a
 * holiday is valued at the last close before it, so the request reaches back far enough to have
 * one.
 */
export const EOD_LOOKBACK_DAYS = 7;

/**
 * Held periods closer than this are asked for in one request: a request costs one call of the
 * plan's quota whatever its length, so two short gaps cost more than one longer range.
 */
export const EOD_MERGE_GAP_DAYS = 30;

/**
 * A fetched range older than this many days is final. A newer one may still gain closes: a fund
 * publishes its NAV a day or two late, and EODHD loads closes a few hours after the market shuts.
 * So for a recent range only the days up to the last close received count as asked for good.
 */
export const EOD_SETTLE_DAYS = 7;

/**
 * The recent days past the last close received (a weekend, a holiday, a close not loaded yet) are
 * asked again only after this many hours. Without the wait, every request for such a day would
 * spend a provider call: the quota is shared by every tenant and the daily job.
 */
export const EOD_UNSETTLED_RETRY_HOURS = 12;

/**
 * An old range the provider answered with no closes at all (a symbol it has stopped carrying, or
 * history beyond the plan) is asked again after this many days, not never: a plan upgrade or a
 * provider fix then fills it in.
 */
export const EOD_EMPTY_RETRY_DAYS = 30;

/** A listing the provider does not have is looked up again after this many days */
export const EOD_MISSING_LISTING_RETRY_DAYS = 30;

const toUnits = (value: string | number | null): number => {
  const units = Number(value);
  return Number.isFinite(units) ? units : 0;
};

/**
 * The days a security was held, from its executions: a period opens on the day the units held
 * stop being zero and closes on the day they return to zero (that day included: the units were
 * held during it). A position still open at the end runs to `through`.
 *
 * The units are added up the way `calculateSecurityPosition` adds them, so a period agrees with
 * the holdings the app shows. A history that starts mid-life (units sold that were never seen
 * bought) reads as held, as a negative position does there. An execution of a trade type this code
 * does not know moves nothing: a background job must not fail on drift.
 */
export function heldPeriods(
  executions: readonly HoldingExecution[],
  through: TimelessDateString,
): DateRange[] {
  const byDate = new Map<TimelessDateString, number>();
  for (const execution of executions) {
    const tradeType = tryToSecurityTradeType(execution.trade_type);
    const delta = tradeType ? QUANTITY_DIRECTION[tradeType] * toUnits(execution.nv) : 0;
    byDate.set(execution.trade_date, (byDate.get(execution.trade_date) ?? 0) + delta);
  }

  const periods: DateRange[] = [];
  let quantity = 0;
  let openedOn: TimelessDateString | null = null;
  for (const date of [...byDate.keys()].sort(compareTimelessDates)) {
    if (compareTimelessDates(date, through) > 0) {
      break;
    }
    quantity += byDate.get(date)!;
    const held = Math.abs(quantity) > QUANTITY_EPSILON;
    if (held && !openedOn) {
      openedOn = date;
    } else if (!held && openedOn) {
      periods.push({ from: openedOn, to: date });
      openedOn = null;
    }
  }
  if (openedOn) {
    periods.push({ from: openedOn, to: through });
  }
  return periods;
}

/** The ranges sorted and joined where they overlap or lie at most `maxGapDays` apart */
export function mergeRanges(ranges: readonly DateRange[], maxGapDays = 0): DateRange[] {
  const sorted = [...ranges].sort(
    (a, b) => compareTimelessDates(a.from, b.from) || compareTimelessDates(a.to, b.to),
  );
  const merged: DateRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (
      last &&
      compareTimelessDates(range.from, addDaysToTimelessDate(last.to, maxGapDays + 1)) <= 0
    ) {
      last.to = maxTimelessDate(last.to, range.to)!;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/** The days of `wanted` that no range of `covered` includes */
export function subtractRanges(
  wanted: readonly DateRange[],
  covered: readonly DateRange[],
): DateRange[] {
  const coveredMerged = mergeRanges(covered);
  const result: DateRange[] = [];
  for (const range of mergeRanges(wanted)) {
    let cursor: TimelessDateString | null = range.from;
    for (const cover of coveredMerged) {
      if (!cursor) {
        break;
      }
      if (compareTimelessDates(cover.to, cursor) < 0) {
        continue;
      }
      if (compareTimelessDates(cover.from, range.to) > 0) {
        break;
      }
      if (compareTimelessDates(cover.from, cursor) > 0) {
        result.push({ from: cursor, to: addDaysToTimelessDate(cover.from, -1) });
      }
      const next = addDaysToTimelessDate(cover.to, 1);
      cursor = compareTimelessDates(next, range.to) > 0 ? null : next;
    }
    if (cursor) {
      result.push({ from: cursor, to: range.to });
    }
  }
  return result;
}

/**
 * The requests to send for a listing: the days it was held, reaching back `EOD_LOOKBACK_DAYS`
 * before each period, capped at `lastDay`, less what was already asked, with near ranges joined
 * into one request.
 */
export function planEodRequests(
  held: readonly DateRange[],
  fetched: readonly DateRange[],
  lastDay: TimelessDateString,
): DateRange[] {
  const wanted = held
    .map(range => ({
      from: addDaysToTimelessDate(range.from, -EOD_LOOKBACK_DAYS),
      to: minTimelessDate(range.to, lastDay)!,
    }))
    .filter(range => compareTimelessDates(range.from, range.to) <= 0);
  return mergeRanges(subtractRanges(wanted, fetched), EOD_MERGE_GAP_DAYS);
}

/**
 * A request's closes may start at most this many days after the start of its range and still count
 * as the full history: holidays, and funds that publish a price once a week. Later than that, the
 * provider did not return the start of the range (a plan limited to recent history, or a listing
 * younger than the holding), and that start is asked again later.
 */
export const EOD_HISTORY_GAP_DAYS = 10;

/** A range recorded as asked; `retryAfterHours` null: final, else asked again after that wait */
export type FetchedRangeRecord = DateRange & { retryAfterHours: number | null };

/** The first and last trading days of the closes a request returned */
export type ReceivedCloses = { first: TimelessDateString; last: TimelessDateString };

/** Whether a request's closes start too late to be its range's full history */
export function closesStartLate(requested: DateRange, received: ReceivedCloses | null): boolean {
  return (
    !!received &&
    compareTimelessDates(
      received.first,
      addDaysToTimelessDate(requested.from, EOD_HISTORY_GAP_DAYS),
    ) > 0
  );
}

/**
 * The ranges to record as asked after a request, so the next plan does not ask them again:
 * - No closes at all: an old range is asked again in `EOD_EMPTY_RETRY_DAYS`, a recent one in
 *   `EOD_UNSETTLED_RETRY_HOURS`.
 * - Closes that start late (`closesStartLate`): the days before the first close are asked again in
 *   `EOD_EMPTY_RETRY_DAYS`, so a plan with more history fills them in.
 * - The rest is final, except in a recent range the days after the last close, which are asked
 *   again in `EOD_UNSETTLED_RETRY_HOURS`.
 */
export function fetchedRangesToRecord(
  requested: DateRange,
  received: ReceivedCloses | null,
  today: TimelessDateString,
): FetchedRangeRecord[] {
  const old =
    compareTimelessDates(requested.to, addDaysToTimelessDate(today, -EOD_SETTLE_DAYS)) < 0;
  const firstIn =
    received && compareTimelessDates(received.last, requested.from) >= 0
      ? maxTimelessDate(received.first, requested.from)!
      : null;
  if (!received || !firstIn) {
    return [
      {
        ...requested,
        retryAfterHours: old ? EOD_EMPTY_RETRY_DAYS * 24 : EOD_UNSETTLED_RETRY_HOURS,
      },
    ];
  }

  const records: FetchedRangeRecord[] = [];
  let from = requested.from;
  if (closesStartLate(requested, received)) {
    records.push({
      from: requested.from,
      to: addDaysToTimelessDate(firstIn, -1),
      retryAfterHours: EOD_EMPTY_RETRY_DAYS * 24,
    });
    from = firstIn;
  }
  if (old) {
    records.push({ from, to: requested.to, retryAfterHours: null });
    return records;
  }
  const lastIn = minTimelessDate(received.last, requested.to)!;
  records.push({ from, to: lastIn, retryAfterHours: null });
  if (compareTimelessDates(lastIn, requested.to) < 0) {
    records.push({
      from: addDaysToTimelessDate(lastIn, 1),
      to: requested.to,
      retryAfterHours: EOD_UNSETTLED_RETRY_HOURS,
    });
  }
  return records;
}

/** Bloomberg-style exchange suffixes the bank puts on symbols (`SPXS LN`), as EODHD exchanges */
const EXCHANGE_BY_SUFFIX: Record<string, readonly string[]> = {
  US: ['US'],
  UN: ['US'],
  UW: ['US'],
  UQ: ['US'],
  UP: ['US'],
  LN: ['LSE'],
  GY: ['XETRA'],
  GR: ['XETRA', 'F'],
  GF: ['F'],
  FP: ['PA'],
  NA: ['AS'],
  BB: ['BR'],
  SW: ['SW'],
  SE: ['SW'],
  IM: ['MI'],
  SM: ['MC'],
  ID: ['IR', 'EUFUND'],
  LX: ['LU', 'EUFUND'],
};

/** German regional exchanges: listed, but thinly traded copies of a main listing */
const REGIONAL_EXCHANGES = new Set(['F', 'STU', 'MU', 'HA', 'DU', 'HM', 'BE']);

export type ListingHint = {
  isin: string;
  /** The currency the security is held in */
  currency: string | null;
  /** The bank's symbol, which may end with a Bloomberg exchange suffix */
  bankSymbol: string | null;
};

function suffixExchanges(bankSymbol: string | null): readonly string[] {
  const suffix = bankSymbol?.trim().split(/\s+/).at(-1)?.toUpperCase();
  return (suffix && bankSymbol?.trim().includes(' ') && EXCHANGE_BY_SUFFIX[suffix]) || [];
}

/**
 * The listing to price a security by, among those the provider has: the one quoted in the
 * currency it is held in, on the exchange the bank's symbol names, on its home market. Null when
 * there is none.
 */
export function chooseEodListing(
  listings: readonly EodhdListing[],
  hint: ListingHint,
): EodhdListing | null {
  const wantedCurrency = hint.currency?.trim().toUpperCase() || null;
  const exchanges = suffixExchanges(hint.bankSymbol);
  const score = (listing: EodhdListing): number => {
    let points = 0;
    if (listing.isin === hint.isin) {
      points += 100;
    }
    const unit = eodPriceUnit(listing.currency);
    if (wantedCurrency && unit.currency === wantedCurrency) {
      points += 50;
      if (unit.divider === 1) {
        points += 5;
      }
    }
    if (exchanges.includes(listing.exchange)) {
      points += 30;
    }
    if (hint.isin.startsWith('US') && listing.exchange === 'US') {
      points += 20;
    }
    if (listing.isPrimary) {
      points += 5;
    }
    if (REGIONAL_EXCHANGES.has(listing.exchange)) {
      points -= 10;
    }
    return points;
  };

  let best: { listing: EodhdListing; points: number } | null = null;
  for (const listing of listings) {
    const points = score(listing);
    if (!best || points > best.points) {
      best = { listing, points };
    }
  }
  return best?.listing ?? null;
}

/** Minor units quoted by exchanges, as their main currency and the divider to it */
const MINOR_UNITS: Record<string, { currency: string; divider: number }> = {
  GBX: { currency: 'GBP', divider: 100 },
  ILA: { currency: 'ILS', divider: 100 },
  ZAC: { currency: 'ZAR', divider: 100 },
};

/**
 * How to read a provider price unit: the main currency (an ISO code) and what to divide the price
 * by to get there. GBX (and `GBp`) is pence: a price of 1376.89 GBX is 13.7689 GBP.
 */
export function eodPriceUnit(raw: string | null | undefined): {
  currency: string | null;
  divider: number;
} {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return { currency: null, divider: 1 };
  }
  if (trimmed === 'GBp') {
    return { currency: 'GBP', divider: 100 };
  }
  const upper = trimmed.toUpperCase();
  return MINOR_UNITS[upper] ?? { currency: upper, divider: 1 };
}

/** The provider price unit as a `Currency`, or null when it is not one the app knows */
export function eodPriceCurrency(raw: string | null | undefined): Currency | null {
  const { currency } = eodPriceUnit(raw);
  return currency ? formatCurrency(currency, true) : null;
}
