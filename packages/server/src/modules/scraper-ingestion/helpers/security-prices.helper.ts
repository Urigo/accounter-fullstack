import { GraphQLError } from 'graphql';
import type {
  PoalimSecurityPriceInput,
  PoalimSecurityPriceRestatementInput,
} from '../../../__generated__/types.js';
import { SecurityTradeType } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
  maxTimelessDate,
  minTimelessDate,
} from '../../../shared/helpers/timeless-date.js';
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
  /** The security's newest restatement when the price was written, or null if it had none */
  basisRestatementId: string | null;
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
 * write the same row twice. The rows of a key and date are taken together, whatever their order:
 * if any is a `HISTORY` close, the `HISTORY` rows win and must agree with each other; otherwise
 * the `LAST_KNOWN` rows must agree. Identical rows collapse into one, and two different prices
 * from the winning source are refused.
 */
export function validatePoalimSecurityPrices(
  prices: readonly PoalimSecurityPriceInput[],
): SecurityPriceRow[] {
  const groups = new Map<string, SecurityPriceRow[]>();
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
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  const rows: SecurityPriceRow[] = [];
  for (const group of groups.values()) {
    const history = group.filter(row => row.source === 'HISTORY');
    const [winner, ...others] = history.length > 0 ? history : group;
    if (others.some(other => !sameValue(winner, other))) {
      throw badInput(
        `Security ${winner.securityKey} has two different ${winner.source} prices for ${winner.priceDate}`,
      );
    }
    rows.push(winner);
  }
  return rows;
}

/** One security of an apply: its key and the newest restatement the user was offered. */
export type SecurityPriceApplyRequest = {
  securityKey: string;
  basedOnRestatementId: string;
};

/**
 * Checks the restatements to apply, and returns one request per key and all their prices.
 *
 * Refused: a key listed twice, a price whose key is not the key of its restatement, a
 * restatement with no prices, since applying it would only delete the stored history, and any
 * LAST_KNOWN price: the apply replaces a security's history, so it takes HISTORY closes only.
 * What depends on the stored restatements and prices is checked by {@link planSecurityPriceApply},
 * under the lock.
 */
export function validatePoalimSecurityPriceRestatements(
  restatements: readonly PoalimSecurityPriceRestatementInput[],
): { requests: SecurityPriceApplyRequest[]; rows: SecurityPriceRow[] } {
  const requests: SecurityPriceApplyRequest[] = [];
  const prices: PoalimSecurityPriceInput[] = [];
  for (const restatement of restatements) {
    const securityKey = restatement.securityKey.trim();
    if (!securityKey) {
      throw badInput('A restatement needs a security key');
    }
    if (requests.some(request => request.securityKey === securityKey)) {
      throw badInput(`Security ${securityKey} is listed twice in the restatements to apply`);
    }
    requests.push({ securityKey, basedOnRestatementId: restatement.basedOnRestatementId });

    for (const price of restatement.prices) {
      if (price.securityKey.trim() !== securityKey) {
        throw badInput(
          `The restatement of security ${securityKey} holds a price of security ${price.securityKey}`,
        );
      }
      if (price.source !== 'HISTORY') {
        throw badInput(
          `The restatement of security ${securityKey} holds a ${price.source} price for ${price.date}: an apply takes HISTORY closes only`,
        );
      }
    }
    if (restatement.prices.length === 0) {
      throw badInput(
        `The restatement of security ${securityKey} has no prices: applying it would only delete its history`,
      );
    }
    prices.push(...restatement.prices);
  }
  return { requests, rows: validatePoalimSecurityPrices(prices) };
}

const storedValue = (stored: StoredSecurityPrice) => ({
  closePrice: Number(stored.closePrice),
  currencyCode: stored.currencyCode,
  currencyDivider:
    stored.currencyDivider === null ? null : (Number(stored.currencyDivider) as 1 | 100),
});

const storedEqualsIncoming = (stored: StoredSecurityPrice, row: SecurityPriceRow): boolean =>
  stored.source === row.source && sameValue(storedValue(stored), row);

/** One date of a security whose new HISTORY close differs from the stored one. */
export type SecurityPriceChange = {
  date: TimelessDateString;
  storedPrice: number;
  newPrice: number;
};

/** The most differing dates a restatement record keeps; its count stays exact. */
export const RESTATEMENT_CHANGES_CAP = 50;

/** A new rewrite of a security's history, as the restatement record to store. */
export type NewSecurityPriceRestatement = {
  securityKey: string;
  firstChangedDate: TimelessDateString;
  lastChangedDate: TimelessDateString;
  /** Exact, even where `changes` holds fewer */
  changedCount: number;
  /** The median of new price / stored price over every differing date */
  impliedRatio: number | null;
  /** Oldest first, at most {@link RESTATEMENT_CHANGES_CAP} */
  changes: SecurityPriceChange[];
};

export type SecurityPriceUploadPlan = {
  /** The prices to upsert: every one that changes what is stored, and none that is held back. */
  writes: SecurityPriceRow[];
  /** Stored prices the upload sends again with the same value: the bank confirmed them */
  confirmed: { securityKey: string; priceDate: TimelessDateString }[];
  inserted: number;
  updated: number;
  unchanged: number;
  /** New rewrites, one per security at most, sorted by key */
  newRestatements: NewSecurityPriceRestatement[];
  /**
   * Securities with differing closes written under an older basis than their newest restatement:
   * prices the user kept. Their open restatements are detected again. Sorted.
   */
  redetectedSecurityKeys: string[];
};

/** The median of the values, or null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function toNewRestatement(
  securityKey: string,
  changes: SecurityPriceChange[],
): NewSecurityPriceRestatement {
  const sorted = [...changes].sort((a, b) => compareTimelessDates(a.date, b.date));
  return {
    securityKey,
    firstChangedDate: sorted[0].date,
    lastChangedDate: sorted.at(-1)!.date,
    changedCount: sorted.length,
    impliedRatio: median(sorted.map(change => change.newPrice / change.storedPrice)),
    changes: sorted.slice(0, RESTATEMENT_CHANGES_CAP),
  };
}

/**
 * Plans an upload against what is stored for its keys and dates.
 *
 * - No stored price: inserted.
 * - A HISTORY close over a LAST_KNOWN price: updated. A LAST_KNOWN price that differs from the
 *   stored LAST_KNOWN price: updated. Neither is a restatement.
 * - A LAST_KNOWN price never replaces a HISTORY close: unchanged.
 * - The stored price sent again with the same value and source: unchanged, and confirmed (its
 *   `fetched_at` moves, its basis stays).
 * - A HISTORY close with the stored close but other currency details: updated. The row is
 *   written again, so it moves to the security's newest restatement. That is harmless: the close
 *   is the same on both bases, so no price changes meaning.
 * - A HISTORY close that differs from the stored HISTORY close (any decimal difference): never
 *   written here, and left out of the counts. What it means depends on the basis the stored close
 *   was written under:
 *   - the security's newest restatement, or none when it has none: the bank's current basis, so
 *     the bank rewrote the history again. These closes make a new restatement, whose dates and
 *     implied ratio come from them alone;
 *   - an older restatement, or none while the security has one: a close the user kept when they
 *     skipped a restatement. It only detects the security's open restatements again.
 *
 * `newestRestatementIds` maps a security to its newest restatement, open or applied.
 */
export function planSecurityPriceUpload(params: {
  rows: readonly SecurityPriceRow[];
  stored: readonly StoredSecurityPrice[];
  newestRestatementIds: ReadonlyMap<string, string>;
}): SecurityPriceUploadPlan {
  const storedByKey = new Map(params.stored.map(row => [priceRowKey(row), row]));
  const plan: SecurityPriceUploadPlan = {
    writes: [],
    confirmed: [],
    inserted: 0,
    updated: 0,
    unchanged: 0,
    newRestatements: [],
    redetectedSecurityKeys: [],
  };
  const changesByKey = new Map<string, SecurityPriceChange[]>();
  const redetected = new Set<string>();

  for (const row of params.rows) {
    const stored = storedByKey.get(priceRowKey(row));
    if (!stored) {
      plan.inserted++;
      plan.writes.push(row);
    } else if (stored.source === 'HISTORY' && row.source === 'LAST_KNOWN') {
      plan.unchanged++;
    } else if (storedEqualsIncoming(stored, row)) {
      plan.unchanged++;
      plan.confirmed.push({ securityKey: row.securityKey, priceDate: row.priceDate });
    } else if (
      stored.source === 'HISTORY' &&
      row.source === 'HISTORY' &&
      Number(stored.closePrice) !== row.closePrice
    ) {
      const newest = params.newestRestatementIds.get(row.securityKey) ?? null;
      if (stored.basisRestatementId === newest) {
        const changes = changesByKey.get(row.securityKey) ?? [];
        changes.push({
          date: row.priceDate,
          storedPrice: Number(stored.closePrice),
          newPrice: row.closePrice,
        });
        changesByKey.set(row.securityKey, changes);
      } else {
        redetected.add(row.securityKey);
      }
    } else {
      plan.updated++;
      plan.writes.push(row);
    }
  }

  plan.newRestatements = [...changesByKey.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([securityKey, changes]) => toNewRestatement(securityKey, changes));
  plan.redetectedSecurityKeys = [...redetected].sort((a, b) => a.localeCompare(b));
  return plan;
}

/** A stored restatement, as the apply checks it. */
export type RecordedSecurityPriceRestatement = {
  id: string;
  securityKey: string;
  open: boolean;
};

export type SecurityPriceApplyPlan = {
  /**
   * Per security, the last date of its applied history: its stored HISTORY closes up to that date
   * are deleted, and later ones kept
   */
  deleteThrough: { securityKey: string; lastDate: TimelessDateString }[];
  /** The prices to insert once those stored HISTORY closes are deleted: all of them */
  writes: SecurityPriceRow[];
  /** The basis each security's prices are written under: the restatement the apply is based on */
  basisRestatementIds: Map<string, string>;
  /** The open restatements to close: of each key, those up to the one the apply is based on */
  closeRestatementIds: string[];
  inserted: number;
  updated: number;
  unchanged: number;
  /** Stored HISTORY closes deleted whose date the apply does not bring back */
  removed: number;
};

/**
 * Checks and plans the apply of restatements. For each security, its stored HISTORY closes up to
 * the last date of the applied history are deleted, and the apply's prices are written, tagged
 * with the restatement the apply is based on. LAST_KNOWN prices are kept, except where the apply
 * brings a HISTORY close for the same date.
 *
 * Stored HISTORY closes dated after the applied history are kept as they are, with their basis:
 * an upload stored them while the history was being fetched. They are on the bank's newest basis,
 * since the stale check below guarantees no newer restatement exists, so deleting them would only
 * lose prices. They count as neither removed nor updated. Only closes written under the
 * restatement the apply is based on can be such closes; any other one after the applied history
 * means the history stops short, and is refused (below).
 *
 * Refused, for each security:
 * - the restatement it is based on is not an open restatement of the security;
 * - the security has a newer restatement than that one: the bank rewrote again after the history
 *   was fetched, so the fetch may be stale;
 * - its first HISTORY close is later than its oldest stored one: the apply would drop history;
 * - a stored HISTORY close dated after its last one was written under another basis than that
 *   restatement: the history stops short, and keeping that close would leave it on the old basis
 *   with no open restatement left to report it.
 *
 * `recorded` is every restatement of the keys, open or applied, in detection order; `stored` is
 * every stored price of the keys. The open restatements closed are those of the key up to and
 * including the one the apply is based on, in detection order.
 *
 * The counts compare each price with what was stored before: a date with no stored price is
 * inserted, a date whose stored price differs is updated, an equal one is unchanged (though
 * written again), and a deleted close whose date the apply does not bring back is removed.
 */
export function planSecurityPriceApply(params: {
  requests: readonly SecurityPriceApplyRequest[];
  rows: readonly SecurityPriceRow[];
  recorded: readonly RecordedSecurityPriceRestatement[];
  stored: readonly StoredSecurityPrice[];
}): SecurityPriceApplyPlan {
  const plan: SecurityPriceApplyPlan = {
    deleteThrough: [],
    writes: [...params.rows],
    basisRestatementIds: new Map(),
    closeRestatementIds: [],
    inserted: 0,
    updated: 0,
    unchanged: 0,
    removed: 0,
  };

  for (const { securityKey, basedOnRestatementId } of params.requests) {
    const recorded = params.recorded.filter(record => record.securityKey === securityKey);
    const basedOnIndex = recorded.findIndex(record => record.id === basedOnRestatementId);
    if (basedOnIndex === -1 || !recorded[basedOnIndex].open) {
      throw badInput(
        `Restatement ${basedOnRestatementId} is not an open restatement of security ${securityKey}: there is nothing to apply`,
      );
    }
    if (basedOnIndex < recorded.length - 1) {
      throw badInput(
        `Security ${securityKey} has a newer restatement than ${basedOnRestatementId}: the bank rewrote its history again, so fetch it again`,
      );
    }

    const oldestStored = minTimelessDate(
      ...params.stored
        .filter(stored => stored.securityKey === securityKey && stored.source === 'HISTORY')
        .map(stored => stored.priceDate),
    );
    const appliedDates = params.rows
      // A guard: validation already refuses any price that is not a HISTORY close.
      .filter(row => row.securityKey === securityKey && row.source === 'HISTORY')
      .map(row => row.priceDate);
    const oldestApplied = minTimelessDate(...appliedDates);
    const lastApplied = maxTimelessDate(...appliedDates);
    if (!lastApplied) {
      throw badInput(
        `The restatement of security ${securityKey} has no prices: applying it would only delete its history`,
      );
    }
    if (oldestStored && oldestApplied && compareTimelessDates(oldestApplied, oldestStored) > 0) {
      throw badInput(
        `The history applied to security ${securityKey} starts on ${oldestApplied}, after its oldest stored close on ${oldestStored}: applying it would drop history`,
      );
    }
    // Closes after the applied history are kept only if an upload wrote them after the rewrite,
    // under the restatement the apply is based on. One from before the rewrite means the history
    // stops short: keeping it would leave a close on the old basis with no open restatement.
    const keptOnOldBasis = params.stored.find(
      stored =>
        stored.securityKey === securityKey &&
        stored.source === 'HISTORY' &&
        compareTimelessDates(stored.priceDate, lastApplied) > 0 &&
        stored.basisRestatementId !== basedOnRestatementId,
    );
    if (keptOnOldBasis) {
      throw badInput(
        `The history applied to security ${securityKey} ends on ${lastApplied}, before its close on ${keptOnOldBasis.priceDate} stored before the rewrite: applying it would keep that close on the old basis`,
      );
    }

    plan.deleteThrough.push({ securityKey, lastDate: lastApplied });
    plan.basisRestatementIds.set(securityKey, basedOnRestatementId);
    plan.closeRestatementIds.push(
      ...recorded
        .slice(0, basedOnIndex + 1)
        // A guard: an apply closes every open one, so none before the newest is applied yet.
        .filter(record => record.open)
        .map(record => record.id),
    );
  }

  const rowKeys = new Set(params.rows.map(row => priceRowKey(row)));
  const storedByKey = new Map(params.stored.map(row => [priceRowKey(row), row]));
  const lastDates = new Map(
    plan.deleteThrough.map(({ securityKey, lastDate }) => [securityKey, lastDate]),
  );
  plan.removed = params.stored.filter(stored => {
    const lastDate = lastDates.get(stored.securityKey);
    return (
      stored.source === 'HISTORY' &&
      lastDate !== undefined &&
      compareTimelessDates(stored.priceDate, lastDate) <= 0 &&
      !rowKeys.has(priceRowKey(stored))
    );
  }).length;
  for (const row of params.rows) {
    const before = storedByKey.get(priceRowKey(row));
    if (!before) {
      plan.inserted++;
    } else if (storedEqualsIncoming(before, row)) {
      plan.unchanged++;
    } else {
      plan.updated++;
    }
  }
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
  /** The oldest stored HISTORY close of the key */
  earliestHistoryDate: TimelessDateString | null;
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

/** The day the owner's ingested executions start: the earliest first trade date of any key. */
export function ownerHistoryStartOf(
  facts: readonly SecurityPriceTargetFacts[],
): TimelessDateString | null {
  return minTimelessDate(...facts.map(fact => fact.firstTradeDate));
}

/**
 * The day a key's full price history is needed from, whatever is stored.
 *
 * - A key whose first executions start its holding: its first trade date.
 * - Otherwise the key was held before its executions show it (only listed in the portfolio,
 *   only known from its stored prices, or first seen being sold, transferred out or paying out):
 *   the day the owner's ingested executions start, or failing that, the first time the portfolio
 *   listed the key.
 */
export function fullHistoryStartOf(
  fact: SecurityPriceTargetFacts,
  ownerHistoryStart: TimelessDateString | null,
): TimelessDateString | null {
  if (fact.firstTradeDate && opensHolding(fact.firstDayTradeTypes)) {
    return fact.firstTradeDate;
  }
  return ownerHistoryStart ?? fact.firstSeenDate;
}

/**
 * The date to fetch a restated security's full history from, so an apply replaces all of it: the
 * earlier of its oldest stored HISTORY close and the start of its full history. A restated key
 * always has facts, since the facts cover every key with stored prices; without them, the oldest
 * changed date.
 */
export function restatementFetchFromOf(params: {
  fact: SecurityPriceTargetFacts | undefined;
  ownerHistoryStart: TimelessDateString | null;
  firstChangedDate: TimelessDateString;
}): TimelessDateString {
  const { fact, ownerHistoryStart, firstChangedDate } = params;
  if (!fact) {
    return firstChangedDate;
  }
  return (
    minTimelessDate(fact.earliestHistoryDate, fullHistoryStartOf(fact, ownerHistoryStart)) ??
    firstChangedDate
  );
}

/**
 * The date to fetch each key's prices from, for every key the owner traded or held.
 *
 * - A key with stored HISTORY closes: the newest one minus {@link HISTORY_OVERLAP_DAYS}. The
 *   overlap catches late-published closes and gives rewrite detection something to compare.
 * - Otherwise: the start of its full history ({@link fullHistoryStartOf}).
 *
 * A key known only from its stored prices (no executions, never listed) is left out: fetching
 * it would cost a bank request every run for a security the owner neither holds nor trades. A
 * restatement of it is still offered and fetched, from the pending restatements. A key with none
 * of these dates is left out too.
 */
export function planSecurityPriceTargets(
  facts: readonly SecurityPriceTargetFacts[],
): SecurityPriceTarget[] {
  const ownerHistoryStart = ownerHistoryStartOf(facts);

  const targets: SecurityPriceTarget[] = [];
  for (const fact of facts) {
    if (fact.firstTradeDate === null && fact.firstSeenDate === null) {
      continue;
    }
    const fetchFrom = fact.latestHistoryDate
      ? addDaysToTimelessDate(fact.latestHistoryDate, -HISTORY_OVERLAP_DAYS)
      : fullHistoryStartOf(fact, ownerHistoryStart);
    if (fetchFrom) {
      targets.push({ securityKey: fact.securityKey, fetchFrom });
    }
  }
  return targets;
}
