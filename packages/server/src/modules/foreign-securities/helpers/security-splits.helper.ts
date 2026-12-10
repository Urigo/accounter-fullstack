import { SecurityTradeType, SecurityTransactionType } from '../../../shared/enums.js';
import { instantToTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { SecurityExecutionRow } from '../types.js';
import { executionAccountKey } from './security-account.helper.js';
import { pairCancellations, type CancellableExecution } from './security-cancellations.helper.js';
import { TRANSFER_PAIRING_WINDOW_DAYS } from './security-cost-basis.helper.js';
import {
  tradeTypeToRaw,
  transactionTypeToRaw,
  tryToSecurityTradeType,
} from './security-execution-enums.helper.js';
import { calculateSecurityPosition } from './security-position.helper.js';

/**
 * Splits, read off the bank's own execution records of them.
 *
 * The bank books a forward split as an extra execution in every account that holds the security:
 * a transfer into the account (`העברה לזכות הפקדון`) under corporate events
 * (`תשלומים ואירועי חברה`), at price 0, for the new units, held × (ratio − 1). It books it a few
 * trading days after the split takes effect, and that booking date is the date a split counts from
 * here, on purpose: the quantity derived from executions changes on the same date, so a value
 * (quantity × price) stays exact across the gap (see `docs/security-prices/plan.md`, decision 6).
 *
 * Only forward splits are read. A transfer out at price 0 under corporate events is never taken
 * for a reverse split: a cancellation or the remnant of a merger looks the same, and reading one
 * as a split would rescale every earlier price by 1/N.
 *
 * Detection is strict, because a wrong ratio silently rescales every earlier price. A candidate is
 * dropped, and the split not used, when:
 * - a transfer out of the same units from another of the owner's accounts pairs with it: a holding
 *   moving between accounts (`TRANSFER_PAIRING_WINDOW_DAYS`, as the FIFO cost basis pairs them);
 * - the account held nothing of the security before the booking date;
 * - the units are not a whole multiple of what the account held;
 * - the same account has a corporate-event transfer out of the security on that date too, which
 *   reads as an exchange of units rather than a split;
 * - the accounts that booked a split of the same security close together disagree on the ratio,
 *   or one account booked twice.
 *
 * Accounts that book the same split on different days, each within `SPLIT_BOOKING_WINDOW_DAYS` of
 * the latest booking before it and at the same ratio, give one split, dated at the earliest
 * booking. Each account's own booking date is kept too: until it, that account still holds the
 * units from before the split.
 */

/** What split detection reads of an execution */
export type SplitExecution = CancellableExecution &
  Pick<SecurityExecutionRow, 'transaction_type' | 'trade_price'>;

export type SecuritySplit = {
  /** The Poalim key the split was booked under */
  securityKey: string;
  /** The bank's earliest booking date: the date the split counts from for the security's price */
  date: TimelessDateString;
  /** Units after the split over units before: 2 for a 2-for-1 split */
  ratio: number;
  /** The executions the split was read off, one per account */
  executionIds: string[];
  /** Each account's own booking of the split */
  bookings: SplitBooking[];
};

/** One account's booking of a split: from this date on, that account holds the units after it */
export type SplitBooking = {
  /** The account, as `executionAccountKey` gives it */
  accountKey: string;
  date: TimelessDateString;
};

/**
 * How far apart, in days, the accounts' bookings of one split may be: each booking within this of
 * the latest one before it
 */
export const SPLIT_BOOKING_WINDOW_DAYS = 30;

/** Fractional units (funds, ETFs) leave float residue; anything below this counts as nothing */
const UNITS_EPSILON = 1e-6;

/** How far a multiple may be from a whole number and still count as one */
const RATIO_EPSILON = 1e-6;

const CORPORATE_EVENTS = transactionTypeToRaw[SecurityTransactionType.PaymentsAndCorporateActions];
const PLAIN_TRANSFER_IN = tradeTypeToRaw[SecurityTradeType.TransferIn];

const TRANSFERS_OUT = new Set([
  SecurityTradeType.TransferOut,
  SecurityTradeType.TransferOutTwoSided,
]);

type Candidate = {
  execution: SplitExecution;
  units: number;
};

type AccountSplit = {
  securityKey: string;
  accountKey: string;
  date: TimelessDateString;
  ratio: number;
  executionIds: string[];
};

function toUnits(nv: string | null): number {
  const units = Math.abs(Number(nv));
  return Number.isFinite(units) ? units : 0;
}

/** Whether a number is a whole number, within float residue */
function wholeNumberOf(value: number): number | null {
  const rounded = Math.round(value);
  return rounded >= 1 && Math.abs(value - rounded) <= RATIO_EPSILON * Math.max(1, rounded)
    ? rounded
    : null;
}

/**
 * The shape of a split booking: a plain transfer in under corporate events at price 0. A missing
 * price is not taken for 0.
 */
function splitCandidateOf(execution: SplitExecution): Candidate | null {
  if (
    execution.transaction_type !== CORPORATE_EVENTS ||
    execution.trade_type !== PLAIN_TRANSFER_IN
  ) {
    return null;
  }
  if (execution.trade_price == null || Number(execution.trade_price) !== 0) {
    return null;
  }
  const units = toUnits(execution.nv);
  return units > UNITS_EPSILON ? { execution, units } : null;
}

const isTransferOut = (execution: SplitExecution) => {
  const tradeType = tryToSecurityTradeType(execution.trade_type);
  return tradeType != null && TRANSFERS_OUT.has(tradeType);
};

/** A transfer out under corporate events, at any price: half of an exchange of units */
const isCorporateTransferOut = (execution: SplitExecution) =>
  execution.transaction_type === CORPORATE_EVENTS && isTransferOut(execution);

/**
 * Whether another of the owner's accounts has a transfer out of the same units that pairs with the
 * candidate: on the candidate's date or up to the pairing window before it.
 */
function isPairedTransfer(candidate: Candidate, executions: readonly SplitExecution[]): boolean {
  const { execution, units } = candidate;
  const accountKey = executionAccountKey(execution);
  return executions.some(
    other =>
      other.id !== execution.id &&
      executionAccountKey(other) !== accountKey &&
      isTransferOut(other) &&
      Math.abs(toUnits(other.nv) - units) <= UNITS_EPSILON &&
      compareTimelessDates(execution.trade_date, other.trade_date) >= 0 &&
      compareTimelessDates(
        execution.trade_date,
        addDaysToTimelessDate(other.trade_date, TRANSFER_PAIRING_WINDOW_DAYS),
      ) <= 0,
  );
}

/**
 * Units the account held of the security at the start of `date`.
 *
 * The ratio is read off this holding at the booking date, not at the date the split took effect,
 * which the executions do not record. A sale or a purchase between the two changes the holding
 * the new units are compared with, and so the ratio (held 10, sold 5 after the split took effect,
 * booked +10: read as 3 for 1, not 2 for 1). `planSplitAdjustments` does not trust a split whose
 * ratio a rewrite of the bank's history contradicts.
 */
function unitsHeldBefore(
  accountExecutions: readonly SplitExecution[],
  date: TimelessDateString,
): number {
  return calculateSecurityPosition(
    accountExecutions.filter(
      execution =>
        compareTimelessDates(execution.trade_date, date) < 0 &&
        tryToSecurityTradeType(execution.trade_type) != null,
    ),
  ).quantity;
}

/** The split ratio one account's booking implies, or null when it implies none for certain */
function accountRatio(held: number, units: number): number | null {
  if (held <= UNITS_EPSILON) {
    return null;
  }
  const multiple = wholeNumberOf(units / held);
  return multiple == null ? null : 1 + multiple;
}

const sameRatio = (a: number, b: number) => Math.abs(a - b) <= RATIO_EPSILON * Math.max(a, b);

/** One security key's splits, one per account first, then merged across accounts */
function detectKeySplits(securityKey: string, executions: readonly SplitExecution[]) {
  const byAccountAndDate = new Map<string, Candidate[]>();
  for (const execution of executions) {
    const candidate = splitCandidateOf(execution);
    if (!candidate || isPairedTransfer(candidate, executions)) {
      continue;
    }
    const groupKey = `${executionAccountKey(execution)}|${execution.trade_date}`;
    const group = byAccountAndDate.get(groupKey);
    if (group) {
      group.push(candidate);
    } else {
      byAccountAndDate.set(groupKey, [candidate]);
    }
  }

  const accountSplits: AccountSplit[] = [];
  for (const candidates of byAccountAndDate.values()) {
    const [{ execution }] = candidates;
    const accountKey = executionAccountKey(execution);
    const accountExecutions = executions.filter(other => executionAccountKey(other) === accountKey);
    if (
      accountExecutions.some(
        other => other.trade_date === execution.trade_date && isCorporateTransferOut(other),
      )
    ) {
      // units both in and out on one day: an exchange, not a split
      continue;
    }
    const held = unitsHeldBefore(accountExecutions, execution.trade_date);
    const units = candidates.reduce((sum, candidate) => sum + candidate.units, 0);
    const ratio = accountRatio(held, units);
    if (ratio != null) {
      accountSplits.push({
        securityKey,
        accountKey,
        date: execution.trade_date,
        ratio,
        executionIds: candidates.map(candidate => candidate.execution.id),
      });
    }
  }

  return mergeAccountSplits(accountSplits);
}

/**
 * The accounts' bookings of one split as one split. A booking within `SPLIT_BOOKING_WINDOW_DAYS`
 * of the latest booking before it is the same event; if the event's ratios disagree, or one
 * account booked twice, it is dropped.
 */
function mergeAccountSplits(accountSplits: AccountSplit[]): SecuritySplit[] {
  const sorted = [...accountSplits].sort(
    (a, b) => compareTimelessDates(a.date, b.date) || a.accountKey.localeCompare(b.accountKey),
  );

  const events: AccountSplit[][] = [];
  for (const split of sorted) {
    const current = events.at(-1);
    const latest = current?.at(-1);
    if (
      current &&
      latest &&
      compareTimelessDates(
        split.date,
        addDaysToTimelessDate(latest.date, SPLIT_BOOKING_WINDOW_DAYS),
      ) <= 0
    ) {
      current.push(split);
    } else {
      events.push([split]);
    }
  }

  const splits: SecuritySplit[] = [];
  for (const event of events) {
    const [first] = event;
    const accounts = new Set(event.map(split => split.accountKey));
    if (accounts.size !== event.length) {
      // the same account booked twice in the event: no way to tell one split from two
      continue;
    }
    if (!event.every(split => sameRatio(split.ratio, first.ratio))) {
      continue;
    }
    splits.push({
      securityKey: first.securityKey,
      date: first.date,
      ratio: first.ratio,
      executionIds: event.flatMap(split => split.executionIds),
      bookings: event.map(split => ({ accountKey: split.accountKey, date: split.date })),
    });
  }
  return splits;
}

/**
 * Every split the owner's executions record, oldest first. Pass one owner's executions of one
 * security business (every key and every account): a split is detected per key, and an account's
 * holding is replayed from its own executions. Cancelled executions and their cancellations are
 * left out.
 */
export function detectSecuritySplits(executions: readonly SplitExecution[]): SecuritySplit[] {
  const { live } = pairCancellations(executions);

  const byKey = new Map<string, SplitExecution[]>();
  for (const execution of live) {
    const group = byKey.get(execution.security);
    if (group) {
      group.push(execution);
    } else {
      byKey.set(execution.security, [execution]);
    }
  }

  return [...byKey]
    .flatMap(([securityKey, keyExecutions]) =>
      detectKeySplits(
        securityKey,
        [...keyExecutions].sort(
          (a, b) => compareTimelessDates(a.trade_date, b.trade_date) || a.id.localeCompare(b.id),
        ),
      ),
    )
    .sort(
      (a, b) => compareTimelessDates(a.date, b.date) || a.securityKey.localeCompare(b.securityKey),
    );
}

/**
 * A rewrite of a key's stored history that an upload detected, open or applied: a row of
 * `poalim_security_price_restatements`
 */
export type PriceRestatement = {
  id: string;
  securityKey: string;
  /** When the rewrite was first detected: with the id, the order restatements are taken in */
  firstDetectedAt: Date;
  /** The latest date whose stored price differed from the bank's new one */
  lastChangedDate: TimelessDateString | null;
  /** The median of new ÷ stored over the dates that differ */
  impliedRatio: number | null;
  /** When the user applied it; null while it is open */
  appliedAt: Date | null;
};

/** A stored price, as much of it as the split adjustment reads */
export type AdjustablePrice = {
  securityKey: string;
  date: TimelessDateString;
  source: 'HISTORY' | 'LAST_KNOWN';
  /** When the stored value was last written, or last confirmed unchanged by an upload */
  fetchedAt: Date;
  /** The key's newest restatement when the row was written; null when the key had none */
  basisRestatementId: string | null;
};

/** A split, and what is known of the bank's rewrite of the stored history for it */
export type SplitAdjustment = SecuritySplit & {
  /** The restatement that recorded the rewrite for this split; null when none did */
  restatement: PriceRestatement | null;
  /**
   * A restatement that recorded the rewrite for this split only after its booking (its last
   * changed date is on or after it). Rows written under it, or a later restatement, are on the
   * adjusted basis; for any other row it is not known.
   */
  lateRewrite: PriceRestatement | null;
  /**
   * A restatement that looks like this split's rewrite, by its place, but whose ratio contradicts
   * the split's: neither is trusted, and the split stays unconfirmed
   */
  conflictingRestatement: PriceRestatement | null;
  /**
   * Whether it is known, for every stored price before it, whether the bank rewrote it for this
   * split: true with a restatement, and without any when a HISTORY price of the key was written on
   * or after the booking and no split-like restatement that matched nothing was first detected on
   * or after the booking. False with a late rewrite (some rows may still be known, see
   * `lateRewrite`) and with a conflicting restatement.
   */
  confirmed: boolean;
};

/** The split adjustment of one Poalim key's stored prices */
export type KeySplitAdjustments = {
  securityKey: string;
  splits: SplitAdjustment[];
  /** Each restatement's place in detection order, by id: what "detected after" compares */
  restatementOrder: Map<string, number>;
  /**
   * Restatements that matched no split, neither on time nor late, and moved prices by more than
   * `UNEXPLAINED_REWRITE_THRESHOLD`: the bank rewrote the history for an event split detection
   * does not read (a 3-for-2 split, say). Every stored HISTORY price dated on or before the last
   * changed date of one is unconfirmed.
   */
  unexplainedRestatements: PriceRestatement[];
  /** The zone a write's instant is read as a date in */
  timeZone?: string;
};

/**
 * A restatement matches splits whose ratios multiply to within this share of 1 ÷ its ratio. Loose
 * enough for a low-priced security, whose adjusted prices the bank rounds.
 */
export const RESTATEMENT_RATIO_TOLERANCE = 0.02;

/**
 * A split takes effect on the market at most this many days before the bank books it. A
 * restatement first detected earlier than that before a split's booking was a rewrite of
 * something else: it can neither match the split nor contradict it.
 */
export const SPLIT_EFFECTIVE_WINDOW_DAYS = 14;

/**
 * A restatement that matched no split and moved prices by more than this share (|1 ÷ implied ratio
 * − 1|) rewrote the history for an event split detection does not read. A one-off correction by
 * the bank moves them by less.
 */
export const UNEXPLAINED_REWRITE_THRESHOLD = 0.1;

/** The order restatements are taken in, as the database orders them: detection, then id */
const compareRestatements = (a: PriceRestatement, b: PriceRestatement) =>
  a.firstDetectedAt.getTime() - b.firstDetectedAt.getTime() ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The ratio of the splits a restatement implies, 1 ÷ its ratio; null when it implies none */
function restatedRatio(restatement: PriceRestatement): number | null {
  const { impliedRatio } = restatement;
  return impliedRatio != null && Number.isFinite(impliedRatio) && impliedRatio > 0
    ? 1 / impliedRatio
    : null;
}

const withinTolerance = (ratio: number, target: number) =>
  Math.abs(ratio - target) <= RESTATEMENT_RATIO_TOLERANCE * target;

/** Whether a restatement's implied ratio is the inverse of `ratio`, within the tolerance */
function fitsRatio(restatement: PriceRestatement, ratio: number): boolean {
  const target = restatedRatio(restatement);
  return target != null && withinTolerance(ratio, target);
}

/**
 * Whether a restatement reads as a forward split's rewrite: its inverse ratio is within the
 * tolerance of a whole number of 2 or more. A one-off correction by the bank moves prices by
 * much less.
 */
function isSplitLike(restatement: PriceRestatement): boolean {
  const target = restatedRatio(restatement);
  if (target == null) {
    return false;
  }
  const whole = Math.round(target);
  return whole >= 2 && withinTolerance(target, whole);
}

/** Whether a restatement moved prices by more than a one-off correction would */
function isUnexplainedRewrite(restatement: PriceRestatement): boolean {
  const target = restatedRatio(restatement);
  return target != null && Math.abs(target - 1) > UNEXPLAINED_REWRITE_THRESHOLD;
}

/**
 * A contiguous run of the key's splits that no restatement was assigned yet, from `start` on in
 * the direction of `step` (1 toward later splits, -1 toward earlier ones) and while `inRun` holds,
 * whose ratios multiply to the restatement's inverse ratio: the shortest such run. Empty when
 * there is none: a split in the run that the bank did not rewrite blocks it.
 */
function fittingRun(
  splits: readonly SecuritySplit[],
  assigned: readonly boolean[],
  restatement: PriceRestatement,
  start: number,
  step: 1 | -1,
  inRun: (split: SecuritySplit) => boolean,
): number[] {
  const run: number[] = [];
  let product = 1;
  for (
    let index = start;
    index >= 0 && index < splits.length && !assigned[index] && inRun(splits[index]);
    index += step
  ) {
    product *= splits[index].ratio;
    run.push(index);
    if (fitsRatio(restatement, product)) {
      return run;
    }
  }
  return [];
}

const bookedAfter = (split: SecuritySplit, date: TimelessDateString | null) =>
  date == null || compareTimelessDates(split.date, date) > 0;

const bookedOnOrBefore = (split: SecuritySplit, date: TimelessDateString | null) =>
  date != null && compareTimelessDates(split.date, date) <= 0;

/** The date a restatement was first detected on, in the tenant's zone */
const detectedOn = (restatement: PriceRestatement, timeZone: string | undefined) =>
  instantToTimelessDate(restatement.firstDetectedAt, timeZone);

/**
 * Whether a restatement can be a split's rewrite, by time: it was first detected no earlier than
 * `SPLIT_EFFECTIVE_WINDOW_DAYS` before the split's booking. A rewrite detected earlier rewrote
 * something else, such as a correction a year before the split.
 */
const canRelate = (
  restatement: PriceRestatement,
  split: SecuritySplit,
  timeZone: string | undefined,
) =>
  compareTimelessDates(
    detectedOn(restatement, timeZone),
    addDaysToTimelessDate(split.date, -SPLIT_EFFECTIVE_WINDOW_DAYS),
  ) >= 0;

/**
 * How one Poalim key's stored prices relate to its splits (`docs/security-prices/plan.md`,
 * decision 6). The restatements are taken in detection order (`firstDetectedAt`, then id), in
 * three passes; a split is assigned at most one restatement. In every pass a restatement only
 * relates to splits it can be the rewrite of by time (`canRelate`): first detected no earlier than
 * `SPLIT_EFFECTIVE_WINDOW_DAYS` before the booking.
 *
 * 1. **Matching.** Each restatement matches a contiguous run of the earliest unassigned splits,
 *    all booked after its `lastChangedDate`, whose ratios multiply to within
 *    `RESTATEMENT_RATIO_TOLERANCE` of 1 ÷ its implied ratio (the bank divides the earlier prices by
 *    the ratio). That is one split, or several when one gap between scrapes spans them. There is no
 *    upper time window, so a long gap still matches.
 * 2. **A late rewrite.** A restatement left over whose `lastChangedDate` is on or after a split's
 *    booking means the bank rewrote after the booking. It is matched by the product of a run too,
 *    anchored at the latest unassigned split booked on or before its last changed date (the split
 *    the rewrite was for) and extended backwards over the unassigned splits before it, never past
 *    an assigned one. An old split the bank rewrote long ago so stays out of the run. Those splits
 *    are unconfirmed, except for the rows written under it or a later restatement, whether it is
 *    open or applied.
 * 3. **A contradiction.** A restatement still left over that reads as a split's rewrite
 *    (`isSplitLike`) contradicts the split it would have matched by its place, the earliest
 *    unassigned one booked after its last changed date: their ratios disagree, as when a sale
 *    between the split taking effect and its booking skews the ratio read off the executions. That
 *    split is unconfirmed.
 *
 * A split with no restatement is confirmed when a HISTORY price of the key was written on or after
 * its booking date (`fetched_at` as a date in the tenant's zone; an upload re-stamps it on
 * confirming an unchanged price): that scrape saw the bank's history and restated nothing, so the
 * bank had rewritten before it. Not when a split-like restatement that matched nothing (in pass 1
 * or 2) was first detected on or after the booking: a scrape since then did see a rewrite, one
 * that fits no split. Otherwise it is unconfirmed.
 *
 * Split detection only reads whole multiples. As a safety net for what it misses, a restatement
 * that matched nothing and moved prices by more than `UNEXPLAINED_REWRITE_THRESHOLD` (a 3-for-2
 * split, say) leaves every stored HISTORY price dated on or before its last changed date
 * unconfirmed (`unexplainedRestatements`). A one-off correction by the bank, which moves prices by
 * less, plays no part in valuation.
 */
export function planSplitAdjustments(params: {
  securityKey: string;
  splits: readonly SecuritySplit[];
  restatements: readonly PriceRestatement[];
  /** When the key's latest HISTORY price was written; null when it has none */
  latestHistoryWrittenAt: Date | null;
  timeZone?: string;
}): KeySplitAdjustments {
  const { securityKey, latestHistoryWrittenAt, timeZone } = params;
  const splits = params.splits
    .filter(split => split.securityKey === securityKey)
    .sort((a, b) => compareTimelessDates(a.date, b.date));
  const restatements = params.restatements
    .filter(restatement => restatement.securityKey === securityKey)
    .sort(compareRestatements);

  const matched: (PriceRestatement | null)[] = splits.map(() => null);
  const late: (PriceRestatement | null)[] = splits.map(() => null);
  const conflicting: (PriceRestatement | null)[] = splits.map(() => null);
  const assigned = () =>
    splits.map(
      (_, index) => matched[index] != null || late[index] != null || conflicting[index] != null,
    );
  const firstUnassigned = (predicate: (split: SecuritySplit) => boolean) => {
    const taken = assigned();
    return splits.findIndex((split, index) => !taken[index] && predicate(split));
  };
  const lastUnassigned = (predicate: (split: SecuritySplit) => boolean) => {
    const taken = assigned();
    return splits.findLastIndex((split, index) => !taken[index] && predicate(split));
  };

  const leftAfterMatching: PriceRestatement[] = [];
  for (const restatement of restatements) {
    const after = (split: SecuritySplit) =>
      bookedAfter(split, restatement.lastChangedDate) && canRelate(restatement, split, timeZone);
    const run = fittingRun(splits, assigned(), restatement, firstUnassigned(after), 1, after);
    for (const index of run) {
      matched[index] = restatement;
    }
    if (run.length === 0) {
      leftAfterMatching.push(restatement);
    }
  }

  const leftAfterLate: PriceRestatement[] = [];
  for (const restatement of leftAfterMatching) {
    const onOrBefore = (split: SecuritySplit) =>
      bookedOnOrBefore(split, restatement.lastChangedDate) &&
      canRelate(restatement, split, timeZone);
    const run = fittingRun(
      splits,
      assigned(),
      restatement,
      lastUnassigned(onOrBefore),
      -1,
      onOrBefore,
    );
    for (const index of run) {
      late[index] = restatement;
    }
    if (run.length === 0) {
      leftAfterLate.push(restatement);
    }
  }

  for (const restatement of leftAfterLate) {
    if (!isSplitLike(restatement)) {
      continue;
    }
    const index = firstUnassigned(
      split =>
        bookedAfter(split, restatement.lastChangedDate) && canRelate(restatement, split, timeZone),
    );
    if (index !== -1) {
      conflicting[index] = restatement;
    }
  }

  const latestHistoryWrittenOn = latestHistoryWrittenAt
    ? instantToTimelessDate(latestHistoryWrittenAt, timeZone)
    : null;
  // When an unexplained split-like rewrite was first detected: a scrape on or after a booking that
  // saw one does not confirm the split
  const unmatchedSplitLikeDetections = leftAfterLate
    .filter(isSplitLike)
    .map(restatement => detectedOn(restatement, timeZone));

  return {
    securityKey,
    splits: splits.map((split, index) => {
      const restatement = matched[index];
      const lateRewrite = late[index];
      const conflictingRestatement = conflicting[index];
      const scrapedSince =
        latestHistoryWrittenOn != null &&
        compareTimelessDates(latestHistoryWrittenOn, split.date) >= 0;
      const unmatchedRewriteSince = unmatchedSplitLikeDetections.some(
        detected => compareTimelessDates(detected, split.date) >= 0,
      );
      return {
        ...split,
        restatement,
        lateRewrite,
        conflictingRestatement,
        confirmed:
          restatement != null ||
          (lateRewrite == null &&
            conflictingRestatement == null &&
            scrapedSince &&
            !unmatchedRewriteSince),
      };
    }),
    restatementOrder: new Map(restatements.map((restatement, index) => [restatement.id, index])),
    unexplainedRestatements: leftAfterLate.filter(isUnexplainedRewrite),
    timeZone,
  };
}

/** Whether a row was written under `restatement` or one detected after it */
function writtenUnderOrAfter(
  plan: KeySplitAdjustments,
  price: AdjustablePrice,
  restatement: PriceRestatement,
): boolean {
  if (price.basisRestatementId == null) {
    return false;
  }
  const writtenUnder = plan.restatementOrder.get(price.basisRestatementId);
  const reference = plan.restatementOrder.get(restatement.id);
  return writtenUnder != null && reference != null && writtenUnder >= reference;
}

/**
 * Whether a stored HISTORY price dated before a split's booking is on the basis the bank adjusted
 * for it, or null when that is not known.
 *
 * - The split matched a restatement R: adjusted when the price was written under R or a
 *   restatement detected after it, or is dated after R's last changed date (a post-split price, or
 *   one not stored before the rewrite). A price kept when the user skipped R is the real price.
 * - A late rewrite R: adjusted when written under R or a restatement detected after it; otherwise
 *   not known.
 * - A conflicting restatement: not known.
 * - Neither, and confirmed: adjusted when the price was written on or after the booking date, or
 *   under no restatement. A price written under some restatement before the booking was written
 *   before the bank's rewrite for this split, so it is not.
 * - Otherwise: not known.
 */
function isAdjustedFor(
  plan: KeySplitAdjustments,
  split: SplitAdjustment,
  price: AdjustablePrice,
): boolean | null {
  const { restatement, lateRewrite } = split;
  if (restatement) {
    if (
      restatement.lastChangedDate != null &&
      compareTimelessDates(price.date, restatement.lastChangedDate) > 0
    ) {
      return true;
    }
    return writtenUnderOrAfter(plan, price, restatement);
  }
  if (lateRewrite) {
    return writtenUnderOrAfter(plan, price, lateRewrite) ? true : null;
  }
  if (!split.confirmed) {
    return null;
  }
  return (
    price.basisRestatementId == null ||
    compareTimelessDates(instantToTimelessDate(price.fetchedAt, plan.timeZone), split.date) >= 0
  );
}

/** The date an account counts a split from: its own booking, or the split's when it booked none */
function bookingDateOf(split: SecuritySplit, accountKey: string | undefined): TimelessDateString {
  if (accountKey == null) {
    return split.date;
  }
  return split.bookings.find(booking => booking.accountKey === accountKey)?.date ?? split.date;
}

/**
 * Whether a stored price is on the basis after a split (its units are the units after it), or null
 * when that is not known. A price dated on or after the split's booking is after the split took
 * effect.
 *
 * A LAST_KNOWN price is real: the bank never rewrites it, so its tag and write time say nothing.
 * Before the booking it is from after the split only when dated after the last changed date of the
 * restatement the split matched, which is when the split had taken effect on the market; otherwise
 * it is from before the split.
 */
function isAfterSplit(
  plan: KeySplitAdjustments,
  split: SplitAdjustment,
  price: AdjustablePrice,
): boolean | null {
  if (compareTimelessDates(price.date, split.date) >= 0) {
    return true;
  }
  if (price.source === 'LAST_KNOWN') {
    const effectiveBy = split.restatement?.lastChangedDate;
    return effectiveBy != null && compareTimelessDates(price.date, effectiveBy) > 0;
  }
  return isAdjustedFor(plan, split, price);
}

/** Whether a HISTORY price is dated within what an unexplained rewrite changed */
const withinUnexplainedRewrite = (plan: KeySplitAdjustments, price: AdjustablePrice) =>
  price.source === 'HISTORY' &&
  plan.unexplainedRestatements.some(
    ({ lastChangedDate }) =>
      lastChangedDate != null && compareTimelessDates(price.date, lastChangedDate) <= 0,
  );

/** What a price-to-units conversion multiplies a stored price by, and whether that is settled */
export type SplitAdjustmentResult = { splitFactor: number; confirmed: boolean };

/**
 * What to multiply a stored price by to get the price of one unit as an account held it at the end
 * of `valuationDate`, and whether that is settled. For valuing a holding: the account's units
 * times this price.
 *
 * Per split of the key: the account holds the units after it from its own booking of it (an
 * account that booked none, because it held nothing then, from the split's earliest booking). The
 * stored price is on the basis after it when dated on or after that earliest booking, or when the
 * bank rewrote it (see `isAdjustedFor`). Where the two differ, the ratio converts: times the ratio
 * when the account still holds the units from before, divided by it when the price is from before
 * a split the account has booked by the valuation date (a price older than the split). When it is
 * not known whether the bank rewrote the price, the split is left out and the result unconfirmed.
 *
 * A LAST_KNOWN price dated before a split's booking is never multiplied up for it; it is only
 * divided, when it is from before the split and valued after the booking. A HISTORY price dated
 * within what an unexplained rewrite changed (see `unexplainedRestatements`) is unconfirmed.
 */
export function adjustPriceForHolding(
  plan: KeySplitAdjustments,
  price: AdjustablePrice,
  valuationDate: TimelessDateString,
  accountKey?: string,
): SplitAdjustmentResult {
  if (price.securityKey !== plan.securityKey) {
    return { splitFactor: 1, confirmed: true };
  }
  let splitFactor = 1;
  let confirmed = !withinUnexplainedRewrite(plan, price);
  for (const split of plan.splits) {
    const priceAfter = isAfterSplit(plan, split, price);
    if (priceAfter == null) {
      confirmed = false;
      continue;
    }
    const holdingAfter = compareTimelessDates(bookingDateOf(split, accountKey), valuationDate) <= 0;
    const lastKnownBeforeBooking =
      price.source === 'LAST_KNOWN' && compareTimelessDates(price.date, split.date) < 0;
    if (priceAfter && !holdingAfter) {
      if (!lastKnownBeforeBooking) {
        splitFactor *= split.ratio;
      }
    } else if (!priceAfter && holdingAfter) {
      splitFactor /= split.ratio;
    }
  }
  return { splitFactor, confirmed };
}

/**
 * What to multiply a stored price by to get the real price on its date, and whether that is
 * settled: the price of a unit as it was on that date.
 *
 * The factor is the product of the ratios of the key's splits booked after the price's date for
 * which the price is on the adjusted basis. It is not confirmed while that is not known for a
 * split booked after the date (see `isAdjustedFor`); such a split is left out of the factor.
 *
 * A LAST_KNOWN price is always real, so it is never multiplied. So is every price of a security
 * whose history the bank does not rewrite (a Tel Aviv one), which should not reach here.
 */
export function adjustStoredPrice(
  plan: KeySplitAdjustments,
  price: AdjustablePrice,
): SplitAdjustmentResult {
  return adjustPriceForHolding(plan, price, price.date);
}
