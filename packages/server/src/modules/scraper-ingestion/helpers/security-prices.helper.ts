import { GraphQLError } from 'graphql';
import type { PoalimSecurityPriceInput } from '../../../__generated__/types.js';
import { SecurityTradeType } from '../../../shared/enums.js';
import { addDaysToTimelessDate, minTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { tryToSecurityTradeType } from '../../foreign-securities/helpers/security-execution-enums.helper.js';

export type SecurityPriceSource = 'HISTORY' | 'LAST_KNOWN';

/** One price, checked and normalised, ready to store. */
export type SecurityPriceRow = {
  securityKey: string;
  priceDate: TimelessDateString;
  closePrice: number;
  currencyCode: string | null;
  currencyDivider: 1 | 100 | null;
  source: SecurityPriceSource;
};

/** A stored price, as read back for comparison. Numerics arrive as text. */
export type StoredSecurityPrice = {
  securityKey: string;
  priceDate: TimelessDateString;
  closePrice: string;
  currencyCode: string | null;
  currencyDivider: string | null;
  source: SecurityPriceSource;
};

export const priceRowKey = (row: { securityKey: string; priceDate: string }): string =>
  `${row.securityKey}|${row.priceDate}`;

function badInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

const sameValue = (
  a: Pick<SecurityPriceRow, 'closePrice' | 'currencyCode' | 'currencyDivider'>,
  b: Pick<SecurityPriceRow, 'closePrice' | 'currencyCode' | 'currencyDivider'>,
): boolean =>
  a.closePrice === b.closePrice &&
  a.currencyCode === b.currencyCode &&
  a.currencyDivider === b.currencyDivider;

/**
 * Checks and normalises an upload's prices: a non-empty key, a positive finite close, a divider
 * of 1, 100 or null, and an upper-cased currency code (blank becomes null).
 *
 * The same key and date twice in one payload is settled here, since one upsert statement cannot
 * write the same row twice: identical rows collapse into one, a `HISTORY` price beats a
 * `LAST_KNOWN` one, and two different prices from the same source are refused.
 */
export function validatePoalimSecurityPrices(
  prices: readonly PoalimSecurityPriceInput[],
): SecurityPriceRow[] {
  const byKey = new Map<string, SecurityPriceRow>();
  for (const price of prices) {
    const securityKey = price.securityKey.trim();
    if (!securityKey) {
      throw badInput('A security price needs a security key');
    }
    if (!Number.isFinite(price.closePrice) || price.closePrice <= 0) {
      throw badInput(
        `Invalid close price for security ${securityKey} on ${price.date}: it must be a positive number`,
      );
    }
    const divider = price.currencyDivider ?? null;
    if (divider !== null && divider !== 1 && divider !== 100) {
      throw badInput(
        `Invalid currency divider ${divider} for security ${securityKey} on ${price.date}: it must be 1 or 100`,
      );
    }
    const row: SecurityPriceRow = {
      securityKey,
      priceDate: price.date,
      closePrice: price.closePrice,
      currencyCode: price.currencyCode?.trim().toUpperCase() || null,
      currencyDivider: divider,
      source: price.source,
    };

    const key = priceRowKey(row);
    const earlier = byKey.get(key);
    if (!earlier) {
      byKey.set(key, row);
    } else if (earlier.source !== row.source) {
      if (row.source === 'HISTORY') {
        byKey.set(key, row);
      }
    } else if (!sameValue(earlier, row)) {
      throw badInput(
        `Security ${securityKey} has two different ${row.source} prices for ${row.priceDate}`,
      );
    }
  }
  return [...byKey.values()];
}

/** Trims and de-duplicates the keys of a replace upload. */
export function normaliseReplaceSecurityKeys(keys: readonly string[] | null | undefined): string[] {
  const normalised = new Set<string>();
  for (const key of keys ?? []) {
    const trimmed = key.trim();
    if (!trimmed) {
      throw badInput('replaceSecurityKeys holds an empty security key');
    }
    normalised.add(trimmed);
  }
  return [...normalised];
}

const storedEqualsIncoming = (stored: StoredSecurityPrice, row: SecurityPriceRow): boolean =>
  stored.source === row.source &&
  sameValue(
    {
      closePrice: Number(stored.closePrice),
      currencyCode: stored.currencyCode,
      currencyDivider:
        stored.currencyDivider === null ? null : (Number(stored.currencyDivider) as 1 | 100),
    },
    row,
  );

/** What an incoming price does to the stored one: the stored row as it would end up after it. */
function effectOf(
  stored: StoredSecurityPrice | undefined,
  row: SecurityPriceRow,
): 'insert' | 'update' | 'none' {
  if (!stored) {
    return 'insert';
  }
  if (stored.source === 'HISTORY' && row.source === 'LAST_KNOWN') {
    // A last known price never replaces a close from the history.
    return 'none';
  }
  return storedEqualsIncoming(stored, row) ? 'none' : 'update';
}

export type SecurityPriceUploadPlan = {
  /** The prices to upsert: every one that changes what is stored now. */
  writes: SecurityPriceRow[];
  inserted: number;
  updated: number;
  unchanged: number;
  /** Deleted HISTORY rows whose date the upload does not bring back */
  removed: number;
  rewrittenSecurityKeys: string[];
};

/**
 * Plans an upload against what is stored.
 *
 * Two states are compared, on purpose:
 * - `before`: what was stored when the upload began, including the HISTORY rows a replace
 *   deleted. The counts are measured against it, so a replace that re-uploads the same series
 *   reports its rows as unchanged rather than inserted.
 * - `current`: what is stored now, after that delete. The writes are measured against it, so a
 *   deleted row the upload brings back is written again.
 *
 * A HISTORY close that differs from a stored HISTORY close for the same date means the bank
 * rewrote the history of that security. Its key is reported, unless it is one being replaced:
 * reporting it again would send the scraper into another replace.
 */
export function planSecurityPriceUpload(params: {
  rows: readonly SecurityPriceRow[];
  before: readonly StoredSecurityPrice[];
  current: readonly StoredSecurityPrice[];
  deleted: readonly StoredSecurityPrice[];
  replaceSecurityKeys: readonly string[];
}): SecurityPriceUploadPlan {
  const beforeByKey = new Map(params.before.map(row => [priceRowKey(row), row]));
  const currentByKey = new Map(params.current.map(row => [priceRowKey(row), row]));
  const replaced = new Set(params.replaceSecurityKeys);
  const incomingKeys = new Set(params.rows.map(priceRowKey));

  const plan: SecurityPriceUploadPlan = {
    writes: [],
    inserted: 0,
    updated: 0,
    unchanged: 0,
    removed: params.deleted.filter(row => !incomingKeys.has(priceRowKey(row))).length,
    rewrittenSecurityKeys: [],
  };
  const rewritten = new Set<string>();

  for (const row of params.rows) {
    const key = priceRowKey(row);
    const before = beforeByKey.get(key);
    const current = currentByKey.get(key);

    if (effectOf(current, row) !== 'none') {
      plan.writes.push(row);
    }

    // A deleted HISTORY row met by a last known price is gone for good: the row changes.
    const beforeEffect =
      before && !current && before.source === 'HISTORY' && row.source === 'LAST_KNOWN'
        ? 'update'
        : effectOf(before, row);
    if (beforeEffect === 'insert') {
      plan.inserted++;
    } else if (beforeEffect === 'update') {
      plan.updated++;
    } else {
      plan.unchanged++;
    }

    if (
      before?.source === 'HISTORY' &&
      row.source === 'HISTORY' &&
      Number(before.closePrice) !== row.closePrice &&
      !replaced.has(row.securityKey)
    ) {
      rewritten.add(row.securityKey);
    }
  }

  plan.rewrittenSecurityKeys = [...rewritten].sort();
  return plan;
}

/** Splits rows into chunks of at most `size`. */
export function chunk<T>(rows: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    chunks.push(rows.slice(i, i + size));
  }
  return chunks;
}

/** How far back from the newest stored HISTORY close the next fetch starts. */
export const HISTORY_OVERLAP_DAYS = 7;

/** Trade types that start a holding. Any other first execution means the units were held before. */
const OPENING_TRADE_TYPES = new Set<SecurityTradeType>([
  SecurityTradeType.Buy,
  SecurityTradeType.StockDistribution,
  SecurityTradeType.TransferIn,
  SecurityTradeType.TransferInTwoSided,
]);

/** What the targets query knows about one security key of the owner. */
export type SecurityPriceTargetFacts = {
  securityKey: string;
  /** The key's first execution date, if it has executions */
  firstTradeDate: TimelessDateString | null;
  /** The bank's trade types of the executions on that date */
  firstDayTradeTypes: readonly string[] | null;
  /** The first time the portfolio listed the key */
  firstSeenDate: TimelessDateString | null;
  /** The newest stored HISTORY close of the key */
  latestHistoryDate: TimelessDateString | null;
};

export type SecurityPriceTarget = {
  securityKey: string;
  fetchFrom: TimelessDateString;
};

/**
 * Whether a key's first executions start its holding, rather than sell or pay out of one.
 *
 * Only when every recognised type of the first day opens a holding: a sale, transfer out,
 * redemption or payout on the same day as a buy means units existed before that day. An intraday
 * round trip is therefore read as an earlier holding too, which only costs fetching more history.
 */
export function opensHolding(tradeTypes: readonly string[] | null): boolean {
  const recognised = (tradeTypes ?? [])
    .map(raw => tryToSecurityTradeType(raw))
    .filter((tradeType): tradeType is SecurityTradeType => tradeType !== null);
  return recognised.length > 0 && recognised.every(tradeType => OPENING_TRADE_TYPES.has(tradeType));
}

/**
 * The date to fetch each key's prices from.
 *
 * - A key with stored HISTORY closes: the newest one minus {@link HISTORY_OVERLAP_DAYS}. The
 *   overlap catches late-published closes and gives rewrite detection something to compare.
 * - A key whose first executions start its holding: its first trade date.
 * - Otherwise the key was held before its executions show it (only listed in the portfolio, or
 *   first seen being sold, transferred out or paying out): the day the owner's ingested
 *   executions start, or failing that, the first time the portfolio listed the key.
 *
 * A key with none of these dates cannot come out of the query, and is left out.
 */
export function planSecurityPriceTargets(
  facts: readonly SecurityPriceTargetFacts[],
): SecurityPriceTarget[] {
  const ownerHistoryStart = minTimelessDate(...facts.map(fact => fact.firstTradeDate));

  const targets: SecurityPriceTarget[] = [];
  for (const fact of facts) {
    let fetchFrom: TimelessDateString | null;
    if (fact.latestHistoryDate) {
      fetchFrom = addDaysToTimelessDate(fact.latestHistoryDate, -HISTORY_OVERLAP_DAYS);
    } else if (fact.firstTradeDate && opensHolding(fact.firstDayTradeTypes)) {
      fetchFrom = fact.firstTradeDate;
    } else {
      fetchFrom = ownerHistoryStart ?? fact.firstSeenDate;
    }
    if (fetchFrom) {
      targets.push({ securityKey: fact.securityKey, fetchFrom });
    }
  }
  return targets;
}
