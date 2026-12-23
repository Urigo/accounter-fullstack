import { SecurityTradeType, SecurityTransactionType } from '../../../shared/enums.js';
import { instantToTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
  differenceInTimelessDays,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { SecurityExecutionRow } from '../types.js';
import { executionAccountKey } from './security-account.helper.js';
import {
  pairCancellations,
  pairSameDayReversals,
  type CancellableExecution,
} from './security-cancellations.helper.js';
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
 * not a split at all when:
 * - a transfer out of the same units from another of the owner's accounts pairs with it: a holding
 *   moving between accounts (`TRANSFER_PAIRING_WINDOW_DAYS`, as the FIFO cost basis pairs them);
 * - the account held nothing of the security before the booking date;
 * - the same account has a corporate-event transfer out of the security on that date too, which
 *   reads as an exchange of units rather than a split.
 *
 * Accounts that book the same split on different days, each within `SPLIT_BOOKING_WINDOW_DAYS` of
 * the latest booking before it and at the same ratio, give one split, dated at the earliest
 * booking. Each account's own booking date is kept too: until it, that account still holds the
 * units from before the split.
 *
 * A booking that is a split, but whose ratio cannot be read for certain, is rejected
 * (`RejectedSplit`), not dropped: the units of some account are not a whole multiple of what it
 * held (a 3-for-2 split, a bonus issue, a read thrown off by a trade), the accounts of one event
 * disagree on the ratio, or one account booked twice in it. Valuation treats it as a split of
 * unknown ratio, so nothing that depends on it is confirmed.
 *
 * The ratio is (held + new) ÷ held, where held is the units on the day the split took effect.
 * Units bought or sold between that day and the booking are on the basis after the split, so the
 * units held at the booking may not give a whole multiple. Then the units held before each change
 * of the holding in the `SPLIT_EFFECTIVE_WINDOW_DAYS` before the booking are tried, latest first,
 * and the first that gives a whole multiple is taken. A trade in that window makes the account's
 * read ambiguous even when it comes out whole: its values from the earliest such trade to its
 * booking are not exact (`SplitBooking.unitsUncertainFrom`), and the ratio counts only when an
 * account with no such trade reads it too (`SecuritySplit.ratioReadCleanly`), or the price history
 * confirms it. The cost basis does not read splits, so it is not affected.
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
  /**
   * Whether an account with no trade of the security in the `SPLIT_EFFECTIVE_WINDOW_DAYS` before
   * its booking read the ratio (every account of the split reads the same one). When not, the
   * ratio is ambiguous: it counts only once the price history confirms it, by a matching
   * restatement or a Tel Aviv effective day.
   */
  ratioReadCleanly: boolean;
};

/** One account's booking of a split: from this date on, that account holds the units after it */
export type SplitBooking = {
  /** The account, as `executionAccountKey` gives it */
  accountKey: string;
  date: TimelessDateString;
  /**
   * The earliest trade of the security in the account in the `SPLIT_EFFECTIVE_WINDOW_DAYS` before
   * the booking: units traded between the split taking effect and its booking, so from it to the
   * booking the account's units may mix both bases and its value is not exact. Null when it traded
   * none.
   */
  unitsUncertainFrom: TimelessDateString | null;
};

/** Why a booking that is a split was rejected: its ratio cannot be read for certain */
export type RejectedSplitReason = 'NOT_WHOLE_MULTIPLE' | 'RATIOS_DISAGREE' | 'BOOKED_TWICE';

/**
 * A split the executions record, whose ratio cannot be read for certain (see
 * `RejectedSplitReason`). Valuation treats it as a split of unknown ratio.
 */
export type RejectedSplit = {
  securityKey: string;
  /** The earliest booking */
  date: TimelessDateString;
  /** Each account's own booking */
  bookings: SplitBooking[];
  reason: RejectedSplitReason;
  executionIds: string[];
};

/**
 * How far apart, in days, the accounts' bookings of one split may be: each booking within this of
 * the latest one before it
 */
export const SPLIT_BOOKING_WINDOW_DAYS = 30;

/**
 * A split takes effect on the market at most this many days before the bank books it. So a
 * restatement first detected earlier than that before a split's booking was a rewrite of something
 * else: it can neither match the split nor contradict it. It is also where a Tel Aviv split's
 * effective day is looked for, and where a trade can have moved the ratio read off a holding.
 */
export const SPLIT_EFFECTIVE_WINDOW_DAYS = 14;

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
  /** Null when no holding gives a whole multiple */
  ratio: number | null;
  executionIds: string[];
  unitsUncertainFrom: TimelessDateString | null;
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
 * the new units are compared with. When that leaves no whole multiple, earlier holdings are tried
 * (`readAccountRatio`). When it still leaves one, the ratio is wrong (held 10, sold 5 after the
 * split took effect, booked +10: read as 3 for 1, not 2 for 1); `planSplitAdjustments` does not
 * trust a split whose ratio a rewrite of the bank's history contradicts.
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

/**
 * The ratio an account's booking of `units` new units on `bookingDate` implies: off the units held
 * at the booking, or else off the units held before each change of the holding in the
 * `SPLIT_EFFECTIVE_WINDOW_DAYS` before it, latest first. Its ratio is null when none gives a whole
 * multiple. `unitsUncertainFrom` is the earliest change in the window, whichever holding gave the
 * ratio. Null when the account held nothing at any of those points: not a split of a holding.
 */
function readAccountRatio(
  accountExecutions: readonly SplitExecution[],
  bookingDate: TimelessDateString,
  units: number,
): { ratio: number | null; unitsUncertainFrom: TimelessDateString | null } | null {
  const windowStart = addDaysToTimelessDate(bookingDate, -SPLIT_EFFECTIVE_WINDOW_DAYS);
  const changeDates = [
    ...new Set(
      accountExecutions
        .filter(
          execution =>
            tryToSecurityTradeType(execution.trade_type) != null &&
            compareTimelessDates(execution.trade_date, windowStart) >= 0 &&
            compareTimelessDates(execution.trade_date, bookingDate) < 0,
        )
        .map(execution => execution.trade_date),
    ),
  ].sort((a, b) => compareTimelessDates(b, a));
  const unitsUncertainFrom = changeDates.at(-1) ?? null;
  const holdings = [bookingDate, ...changeDates].map(date =>
    unitsHeldBefore(accountExecutions, date),
  );
  if (holdings.every(held => held <= UNITS_EPSILON)) {
    return null;
  }
  for (const held of holdings) {
    const ratio = accountRatio(held, units);
    if (ratio != null) {
      return { ratio, unitsUncertainFrom };
    }
  }
  return { ratio: null, unitsUncertainFrom };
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
    const units = candidates.reduce((sum, candidate) => sum + candidate.units, 0);
    const read = readAccountRatio(accountExecutions, execution.trade_date, units);
    if (read) {
      accountSplits.push({
        securityKey,
        accountKey,
        date: execution.trade_date,
        ratio: read.ratio,
        executionIds: candidates.map(candidate => candidate.execution.id),
        unitsUncertainFrom: read.unitsUncertainFrom,
      });
    }
  }

  return mergeAccountSplits(accountSplits);
}

/** A split and the splits rejected, as detection returns them */
export type SplitDetection = { splits: SecuritySplit[]; rejected: RejectedSplit[] };

/**
 * The accounts' bookings of one split as one split. A booking within `SPLIT_BOOKING_WINDOW_DAYS`
 * of the latest booking before it is the same event. The event is rejected when an account's ratio
 * is not a whole multiple, when the ratios disagree, or when one account booked twice.
 */
function mergeAccountSplits(accountSplits: AccountSplit[]): SplitDetection {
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

  const detection: SplitDetection = { splits: [], rejected: [] };
  for (const event of events) {
    const [first] = event;
    const reject = (reason: RejectedSplitReason) =>
      detection.rejected.push({
        securityKey: first.securityKey,
        date: first.date,
        bookings: event.map(split => ({
          accountKey: split.accountKey,
          date: split.date,
          unitsUncertainFrom: split.unitsUncertainFrom,
        })),
        reason,
        executionIds: event.flatMap(split => split.executionIds),
      });
    const accounts = new Set(event.map(split => split.accountKey));
    if (accounts.size !== event.length) {
      // the same account booked twice in the event: no way to tell one split from two
      reject('BOOKED_TWICE');
      continue;
    }
    const { ratio } = first;
    if (ratio == null || event.some(split => split.ratio == null)) {
      reject('NOT_WHOLE_MULTIPLE');
      continue;
    }
    if (!event.every(split => split.ratio != null && sameRatio(split.ratio, ratio))) {
      reject('RATIOS_DISAGREE');
      continue;
    }
    detection.splits.push({
      securityKey: first.securityKey,
      date: first.date,
      ratio,
      executionIds: event.flatMap(split => split.executionIds),
      bookings: event.map(split => ({
        accountKey: split.accountKey,
        date: split.date,
        unitsUncertainFrom: split.unitsUncertainFrom,
      })),
      ratioReadCleanly: event.some(split => split.unitsUncertainFrom == null),
    });
  }
  return detection;
}

/**
 * Every split the owner's executions record, oldest first, and the splits rejected because their
 * ratio cannot be read for certain. Pass one owner's executions of one security business (every
 * key and every account): a split is detected per key, and an account's holding is replayed from
 * its own executions. Cancelled executions and their cancellations are left out, and so are a
 * same-day reversed buy and the unflagged sale that undoes it.
 */
export function detectSecuritySplitEvents(executions: readonly SplitExecution[]): SplitDetection {
  // as the FIFO replay has it: a same-day reversed buy and its sale drop out too
  const { live } = pairSameDayReversals(pairCancellations(executions).live);

  const byKey = new Map<string, SplitExecution[]>();
  for (const execution of live) {
    const group = byKey.get(execution.security);
    if (group) {
      group.push(execution);
    } else {
      byKey.set(execution.security, [execution]);
    }
  }

  const perKey = [...byKey].map(([securityKey, keyExecutions]) =>
    detectKeySplits(
      securityKey,
      [...keyExecutions].sort(
        (a, b) => compareTimelessDates(a.trade_date, b.trade_date) || a.id.localeCompare(b.id),
      ),
    ),
  );
  const byDateThenKey = (
    a: { date: TimelessDateString; securityKey: string },
    b: { date: TimelessDateString; securityKey: string },
  ) => compareTimelessDates(a.date, b.date) || a.securityKey.localeCompare(b.securityKey);
  return {
    splits: perKey.flatMap(detection => detection.splits).sort(byDateThenKey),
    rejected: perKey.flatMap(detection => detection.rejected).sort(byDateThenKey),
  };
}

/** The splits of `detectSecuritySplitEvents`, without the rejected ones */
export function detectSecuritySplits(executions: readonly SplitExecution[]): SecuritySplit[] {
  return detectSecuritySplitEvents(executions).splits;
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
  /**
   * The day the split took effect on the market, when known: from it to the booking a real price
   * is already the price after the split while the units are still the units before it. For a
   * foreign split, the day after the last changed date of the restatement it matched; for a Tel
   * Aviv one, the day its close dropped by the ratio (`findSplitEffectiveDate`). Null otherwise.
   */
  effectiveDate: TimelessDateString | null;
};

/**
 * Where a key trades, which decides how its stored prices relate to a split: a foreign security's
 * history is rewritten by the bank, a Tel Aviv one's is real on both sides of it. Unknown when the
 * bank does not say: a price before a split's booking is then on no known basis.
 */
export type SplitPriceBasis = 'FOREIGN' | 'TEL_AVIV' | 'UNKNOWN';

/** The split adjustment of one Poalim key's stored prices */
export type KeySplitAdjustments = {
  securityKey: string;
  basis: SplitPriceBasis;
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
  /** Splits of unknown ratio that the key's prices or its holdings cross (see `UnresolvedSplit`) */
  unresolvedSplits: UnresolvedSplit[];
  /** The zone a write's instant is read as a date in */
  timeZone?: string;
};

/** Why a split is of unknown ratio for valuation */
export type UnresolvedSplitReason =
  | RejectedSplitReason
  /** Read off a holding traded in the lag, and not confirmed by the price history */
  | 'RATIO_NOT_CONFIRMED'
  /** Booked under another Poalim key of the same security */
  | 'OTHER_KEY';

/**
 * A split whose ratio is not known for certain, or that was booked under another key and is not
 * the same event as a resolved split of this one (see `settleSplits`). Nothing is
 * converted for it: a value is confirmed only where the price and the account's units are known
 * to be on the same side of it. A price is after it from its earliest booking, before it until
 * `priceBasisUnknownFrom`, and on no known basis between.
 */
export type UnresolvedSplit = {
  securityKey: string;
  /** The earliest booking */
  date: TimelessDateString;
  /**
   * Each account's own booking: until it, that account holds the units before the split, and from
   * its `unitsUncertainFrom` to it, a mix of both
   */
  bookings: SplitBooking[];
  reason: UnresolvedSplitReason;
  /**
   * From when a price before the booking is on no known basis: the start of the
   * `SPLIT_EFFECTIVE_WINDOW_DAYS` before it for a real (Tel Aviv) price; null, from the first
   * price on, where the bank may have rewritten the history
   */
  priceBasisUnknownFrom: TimelessDateString | null;
};

type UnresolvableSplit = Pick<SecuritySplit, 'securityKey' | 'date'> & {
  bookings: readonly SplitBooking[];
};

/**
 * A split booked under another key of the security is the same event as one of the key's own
 * resolved splits when its ratio is within this share of the own split's ratio...
 */
export const OTHER_KEY_SPLIT_RATIO_TOLERANCE = 0.02;

/** ...and its earliest booking is within this many days of the own split's */
export const OTHER_KEY_SPLIT_BOOKING_DAYS = 14;

/** Whether another key's split is the same event as a resolved split of the key (a dual listing) */
const isSameEvent = (other: SecuritySplit, own: SecuritySplit) =>
  Math.abs(other.ratio - own.ratio) <= OTHER_KEY_SPLIT_RATIO_TOLERANCE * own.ratio &&
  Math.abs(differenceInTimelessDays(other.date, own.date)) <= OTHER_KEY_SPLIT_BOOKING_DAYS;

const earliestOf = (...dates: (TimelessDateString | null)[]) =>
  dates
    .filter((date): date is TimelessDateString => date != null)
    .reduce<TimelessDateString | null>(
      (earliest, date) =>
        earliest == null || compareTimelessDates(date, earliest) < 0 ? date : earliest,
      null,
    );

/**
 * One account's booking of a split it booked under two keys: from the later booking every unit it
 * holds is after the split; from the earlier one its units mix both bases
 */
function bookedUnderBothKeys(a: SplitBooking, b: SplitBooking): SplitBooking {
  const [earlier, later] = compareTimelessDates(a.date, b.date) <= 0 ? [a, b] : [b, a];
  return {
    accountKey: a.accountKey,
    date: later.date,
    unitsUncertainFrom: earliestOf(
      earlier.date === later.date ? null : earlier.date,
      a.unitsUncertainFrom,
      b.unitsUncertainFrom,
    ),
  };
}

/**
 * The splits of a key's plan, resolved and unresolved.
 *
 * Resolved: the key's own splits whose ratio is known (`resolved`). A split booked under another
 * key of the security that is the same event as one of them (`isSameEvent`: a dual listing whose
 * keys both book the split) joins it: the accounts that booked it under the other key count it
 * from their own booking, as the accounts of one key do. An account that booked it under both keys
 * on different days holds units of both bases between the two (its value adds the units of every
 * key up): it counts the split from the later booking, and its units are uncertain from the
 * earlier one (`SplitBooking.unitsUncertainFrom`).
 *
 * Unresolved: the key's own rejected splits and those whose ratio was not confirmed, and every
 * other split and rejected split booked under another key (`OTHER_KEY`), as for a key whose
 * market is unknown.
 */
function settleSplits(params: {
  securityKey: string;
  basis: SplitPriceBasis;
  resolved: readonly SplitAdjustment[];
  unconfirmedRatios: readonly UnresolvableSplit[];
  splits: readonly SecuritySplit[];
  rejected: readonly RejectedSplit[];
}): Pick<KeySplitAdjustments, 'splits' | 'unresolvedSplits'> {
  const { securityKey, basis } = params;
  const joined = new Set<SecuritySplit>();
  const splits = params.resolved.map(own => {
    const sameEvent = params.splits.filter(
      other => other.securityKey !== securityKey && !joined.has(other) && isSameEvent(other, own),
    );
    if (sameEvent.length === 0) {
      return own;
    }
    const bookings = [...own.bookings];
    for (const other of sameEvent) {
      joined.add(other);
      for (const booking of other.bookings) {
        const index = bookings.findIndex(existing => existing.accountKey === booking.accountKey);
        if (index === -1) {
          bookings.push(booking);
        } else {
          bookings[index] = bookedUnderBothKeys(bookings[index], booking);
        }
      }
    }
    return { ...own, bookings };
  });
  const unknownFrom = (date: TimelessDateString, ownKey: boolean) =>
    ownKey && basis === 'TEL_AVIV'
      ? addDaysToTimelessDate(date, -SPLIT_EFFECTIVE_WINDOW_DAYS)
      : null;
  const of = (split: UnresolvableSplit, reason: UnresolvedSplitReason): UnresolvedSplit => {
    const ownKey = split.securityKey === securityKey;
    return {
      securityKey: split.securityKey,
      date: split.date,
      bookings: split.bookings.map(({ accountKey, date, unitsUncertainFrom }) => ({
        accountKey,
        date,
        unitsUncertainFrom,
      })),
      reason: ownKey ? reason : 'OTHER_KEY',
      priceBasisUnknownFrom: unknownFrom(split.date, ownKey),
    };
  };
  const unresolvedSplits = [
    ...params.unconfirmedRatios
      .filter(split => split.securityKey === securityKey)
      .map(split => of(split, 'RATIO_NOT_CONFIRMED')),
    ...params.rejected.map(rejected => of(rejected, rejected.reason)),
    ...params.splits
      .filter(split => split.securityKey !== securityKey && !joined.has(split))
      .map(split => of(split, 'OTHER_KEY')),
  ].sort((a, b) => compareTimelessDates(a.date, b.date));
  return { splits, unresolvedSplits };
}

/**
 * A restatement matches splits whose ratios multiply to within this share of 1 ÷ its ratio. Loose
 * enough for a low-priced security, whose adjusted prices the bank rounds.
 */
export const RESTATEMENT_RATIO_TOLERANCE = 0.02;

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

const bookedAfter = (split: Pick<SecuritySplit, 'date'>, date: TimelessDateString | null) =>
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
  split: Pick<SecuritySplit, 'date'>,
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
 *
 *    That reading is not trusted when the restatement would also be a late rewrite (pass 2) of
 *    splits booked by its last changed date, and it did not change prices up to the
 *    `SPLIT_EFFECTIVE_WINDOW_DAYS` before the later split's booking (which would make it that
 *    split's own rewrite). After a long gap in scraping, a late rewrite of an earlier split can be
 *    first detected just before a later split of the same ratio is booked. Such a restatement is
 *    set aside until the others are matched, then decided again: when the later split was taken
 *    meanwhile (by its own rewrite) it goes on to pass 2; when only the forward run still fits it
 *    matches it; when both still fit it is given to neither, and every split of both runs gets it
 *    as its conflicting restatement and is unconfirmed. It then counts as a split-like rewrite
 *    that matched nothing.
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
 *
 * A rejected split of the key (`RejectedSplit`) takes no part in the passes, but it does hold back
 * its rewrite: in pass 1, every restatement that can be the rewrite of a rejected split booked
 * after its last changed date, and before the first split it would match, may be that split's (a
 * small correction detected first does not settle which). It matches nothing, so a large one is
 * unexplained, and it contradicts the split after (pass 3) rather than matching it.
 *
 * A split whose ratio was read off a holding traded in the lag (`ratioReadCleanly` false) counts
 * only when a restatement matched it, on time or late. Otherwise it is unresolved, like a rejected
 * split and a split booked under another key that is not the same event as a resolved split of
 * this one (see `settleSplits`): every price before its booking is unconfirmed (`unresolvedSplits`).
 */
export function planSplitAdjustments(params: {
  securityKey: string;
  /** The security's splits, of every key: another key's joins a split of this one or is unresolved */
  splits: readonly SecuritySplit[];
  /** The security's rejected splits, of every key */
  rejected?: readonly RejectedSplit[];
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

  // A restatement that could be the rewrite of a rejected split of the key is held back from
  // matching a later split: every one, since which of them is the rejected split's is not known
  const ownRejected = (params.rejected ?? []).filter(
    rejected => rejected.securityKey === securityKey,
  );
  const takenByRejected = new Set<PriceRestatement>();

  // The run a restatement would take in pass 2, as a late rewrite of splits booked by its last
  // changed date
  const lateRun = (restatement: PriceRestatement) => {
    const onOrBefore = (split: SecuritySplit) =>
      bookedOnOrBefore(split, restatement.lastChangedDate) &&
      canRelate(restatement, split, timeZone);
    return fittingRun(splits, assigned(), restatement, lastUnassigned(onOrBefore), -1, onOrBefore);
  };
  // A rewrite that changed prices up to the window before a split's booking is that split's own,
  // not a late rewrite of an earlier one
  const changedUpToBooking = (restatement: PriceRestatement, split: SecuritySplit) =>
    restatement.lastChangedDate != null &&
    compareTimelessDates(
      restatement.lastChangedDate,
      addDaysToTimelessDate(split.date, -SPLIT_EFFECTIVE_WINDOW_DAYS),
    ) >= 0;
  // Restatements that fit a later split and, as a late rewrite, an earlier one too: decided once
  // pass 1 has given out the rest, since a later split's own rewrite may settle which it is
  const setAside: PriceRestatement[] = [];
  // Those still fitting both ways: given to neither, and every split of both runs is unconfirmed
  const ambiguous = new Set<PriceRestatement>();

  const leftAfterMatching: PriceRestatement[] = [];
  for (const restatement of restatements) {
    const after = (split: Pick<SecuritySplit, 'date'>) =>
      bookedAfter(split, restatement.lastChangedDate) && canRelate(restatement, split, timeZone);
    const start = firstUnassigned(after);
    const mayBeRejectedRewrite = ownRejected.some(
      rejected =>
        after(rejected) &&
        (start === -1 || compareTimelessDates(rejected.date, splits[start].date) < 0),
    );
    if (mayBeRejectedRewrite) {
      takenByRejected.add(restatement);
      continue;
    }
    const run = fittingRun(splits, assigned(), restatement, start, 1, after);
    if (
      run.length > 0 &&
      !changedUpToBooking(restatement, splits[run[0]]) &&
      lateRun(restatement).length > 0
    ) {
      setAside.push(restatement);
      continue;
    }
    for (const index of run) {
      matched[index] = restatement;
    }
    if (run.length === 0) {
      leftAfterMatching.push(restatement);
    }
  }
  for (const restatement of setAside) {
    const after = (split: Pick<SecuritySplit, 'date'>) =>
      bookedAfter(split, restatement.lastChangedDate) && canRelate(restatement, split, timeZone);
    const forward = fittingRun(splits, assigned(), restatement, firstUnassigned(after), 1, after);
    const backward = lateRun(restatement);
    if (forward.length > 0 && backward.length > 0) {
      ambiguous.add(restatement);
      for (const index of [...forward, ...backward]) {
        conflicting[index] = restatement;
      }
    } else if (forward.length > 0) {
      for (const index of forward) {
        matched[index] = restatement;
      }
    } else {
      leftAfterMatching.push(restatement);
    }
  }

  const notLate = new Set<PriceRestatement>();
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
      notLate.add(restatement);
    }
  }
  // what matched no split, in detection order: a rejected split's rewrite among it
  const leftAfterLate = restatements.filter(
    restatement =>
      notLate.has(restatement) || takenByRejected.has(restatement) || ambiguous.has(restatement),
  );

  for (const restatement of leftAfterLate) {
    if (!isSplitLike(restatement) || ambiguous.has(restatement)) {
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

  const adjustments = splits.map((split, index): SplitAdjustment => {
    const restatement = matched[index];
    const lateRewrite = late[index];
    const conflictingRestatement = conflicting[index];
    const scrapedSince =
      latestHistoryWrittenOn != null &&
      compareTimelessDates(latestHistoryWrittenOn, split.date) >= 0;
    const unmatchedRewriteSince = unmatchedSplitLikeDetections.some(
      detected => compareTimelessDates(detected, split.date) >= 0,
    );
    // The bank's rewrite stops at the last day before the run's first split took effect. When a
    // run spans several splits, when each later one took effect is not known.
    const firstOfRun = restatement != null && (index === 0 || matched[index - 1] !== restatement);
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
      effectiveDate:
        firstOfRun && restatement.lastChangedDate != null
          ? addDaysToTimelessDate(restatement.lastChangedDate, 1)
          : null,
    };
  });
  // A ratio read off a holding traded in the lag counts only when a restatement confirms it
  const ratioConfirmed = (adjustment: SplitAdjustment) =>
    adjustment.ratioReadCleanly || adjustment.restatement != null || adjustment.lateRewrite != null;

  return {
    securityKey,
    basis: 'FOREIGN',
    ...settleSplits({
      securityKey,
      basis: 'FOREIGN',
      resolved: adjustments.filter(ratioConfirmed),
      unconfirmedRatios: adjustments.filter(adjustment => !ratioConfirmed(adjustment)),
      splits: params.splits,
      rejected: params.rejected ?? [],
    }),
    restatementOrder: new Map(restatements.map((restatement, index) => [restatement.id, index])),
    unexplainedRestatements: leftAfterLate.filter(isUnexplainedRewrite),
    timeZone,
  };
}

/** A stored close of a key, as much of it as finding a split's effective day reads */
export type SplitClose = { date: TimelessDateString; closePrice: number };

/** How far a day's change of the close may be from 1 ÷ the ratio and still mark the split */
export const SPLIT_EFFECTIVE_CHANGE_TOLERANCE = 0.1;

/**
 * Drops whose distances from 1 ÷ the ratio are within this share of it of the closest one's are a
 * tie: none of them is the effective day
 */
export const SPLIT_EFFECTIVE_TIE_TOLERANCE = 0.01;

/**
 * At most this many calendar days between a close and the close its change is measured from:
 * enough for a weekend and a holiday, not for a gap in the stored history
 */
export const SPLIT_EFFECTIVE_PREVIOUS_CLOSE_DAYS = 7;

/**
 * The day a split of a Tel Aviv security took effect, read off its closes: of the closes dated in
 * the `SPLIT_EFFECTIVE_WINDOW_DAYS` before the booking, the one whose change from the stored close
 * before it is closest to 1 ÷ the ratio, within `SPLIT_EFFECTIVE_CHANGE_TOLERANCE` of it. Null when
 * none qualifies, or another comes within `SPLIT_EFFECTIVE_TIE_TOLERANCE` of the closest.
 *
 * Only the split's own closes are read, from twice the window before the booking: the close a
 * change is measured from is in them, and at most `SPLIT_EFFECTIVE_PREVIOUS_CLOSE_DAYS` before the
 * close tested. A day after a gap in the stored history cannot be the effective day, so a close of
 * another split's window is never compared with.
 */
export function findSplitEffectiveDate(
  split: Pick<SecuritySplit, 'date' | 'ratio'>,
  closes: readonly SplitClose[],
): TimelessDateString | null {
  const target = 1 / split.ratio;
  const windowStart = addDaysToTimelessDate(split.date, -SPLIT_EFFECTIVE_WINDOW_DAYS);
  const readFrom = addDaysToTimelessDate(split.date, -2 * SPLIT_EFFECTIVE_WINDOW_DAYS);
  const sorted = closes
    .filter(
      close =>
        compareTimelessDates(close.date, readFrom) >= 0 &&
        compareTimelessDates(close.date, split.date) < 0,
    )
    .sort((a, b) => compareTimelessDates(a.date, b.date));
  const candidates: { date: TimelessDateString; distance: number }[] = [];
  for (let index = 1; index < sorted.length; index++) {
    const { date, closePrice } = sorted[index];
    const { date: previousDate, closePrice: previous } = sorted[index - 1];
    if (
      compareTimelessDates(date, windowStart) < 0 ||
      differenceInTimelessDays(date, previousDate) > SPLIT_EFFECTIVE_PREVIOUS_CLOSE_DAYS ||
      !Number.isFinite(previous) ||
      previous <= 0
    ) {
      continue;
    }
    const distance = Math.abs(closePrice / previous - target);
    if (distance <= SPLIT_EFFECTIVE_CHANGE_TOLERANCE * target) {
      candidates.push({ date, distance });
    }
  }
  const closest = Math.min(...candidates.map(candidate => candidate.distance));
  const nearClosest = candidates.filter(
    candidate => candidate.distance - closest <= SPLIT_EFFECTIVE_TIE_TOLERANCE * target,
  );
  return nearClosest.length === 1 ? nearClosest[0].date : null;
}

/**
 * How one Tel Aviv Poalim key's stored prices relate to its splits (`docs/security-prices/plan.md`,
 * decision 6). Its prices are real on both sides of a split: the bank rewrites nothing, and only
 * the booking lag matters. From the day the split took effect to its booking a price is already
 * the price after it, while the units derived from executions are still the units before it. Each
 * split's effective day is read off the closes (`findSplitEffectiveDate`), and a price dated from
 * it to the booking is multiplied back by the ratio. When no day qualifies, a price dated in the
 * `SPLIT_EFFECTIVE_WINDOW_DAYS` before the booking is unconfirmed, and a split whose ratio was read
 * off a holding traded in the lag is unresolved (`unresolvedSplits`): its effective day is what
 * confirms its ratio.
 *
 * The bank should not rewrite a Tel Aviv history, but `is_foreign` is inferred: a restatement of
 * the key that moved prices by more than `UNEXPLAINED_REWRITE_THRESHOLD` leaves its prices up to
 * its last changed date unconfirmed, as for a foreign key (`unexplainedRestatements`).
 */
export function planTelAvivSplitAdjustments(params: {
  securityKey: string;
  /** The security's splits, of every key: another key's joins a split of this one or is unresolved */
  splits: readonly SecuritySplit[];
  /** The security's rejected splits, of every key */
  rejected?: readonly RejectedSplit[];
  /** The key's stored HISTORY closes before each split's booking */
  closes: readonly SplitClose[];
  restatements?: readonly PriceRestatement[];
}): KeySplitAdjustments {
  const { securityKey, closes } = params;
  const adjustments = ownSplits(params.splits, securityKey).map((split): SplitAdjustment => {
    const effectiveDate = findSplitEffectiveDate(split, closes);
    return {
      ...split,
      restatement: null,
      lateRewrite: null,
      conflictingRestatement: null,
      confirmed: effectiveDate != null,
      effectiveDate,
    };
  });
  const ratioConfirmed = (adjustment: SplitAdjustment) =>
    adjustment.ratioReadCleanly || adjustment.effectiveDate != null;
  return {
    securityKey,
    basis: 'TEL_AVIV',
    ...settleSplits({
      securityKey,
      basis: 'TEL_AVIV',
      resolved: adjustments.filter(ratioConfirmed),
      unconfirmedRatios: adjustments.filter(adjustment => !ratioConfirmed(adjustment)),
      splits: params.splits,
      rejected: params.rejected ?? [],
    }),
    restatementOrder: new Map(),
    unexplainedRestatements: unexplainedOf(params.restatements, securityKey),
  };
}

/**
 * How the stored prices of a Poalim key the bank does not say is foreign or Tel Aviv relate to its
 * splits: not known. A price dated before a split's booking is left unmultiplied and unconfirmed
 * (whether the bank rewrote it, or it is real, is not known); a price from the booking on is after
 * the split, as for any key. A split whose ratio was read off a holding traded in the lag is
 * unresolved, and a restatement that moved prices by more than `UNEXPLAINED_REWRITE_THRESHOLD`
 * leaves the prices up to its last changed date unconfirmed: the key may well be foreign.
 */
export function planUnknownSplitAdjustments(params: {
  securityKey: string;
  /** The security's splits, of every key: another key's joins a split of this one or is unresolved */
  splits: readonly SecuritySplit[];
  /** The security's rejected splits, of every key */
  rejected?: readonly RejectedSplit[];
  restatements?: readonly PriceRestatement[];
}): KeySplitAdjustments {
  const { securityKey } = params;
  const adjustments = ownSplits(params.splits, securityKey).map((split): SplitAdjustment => ({
    ...split,
    restatement: null,
    lateRewrite: null,
    conflictingRestatement: null,
    confirmed: false,
    effectiveDate: null,
  }));
  return {
    securityKey,
    basis: 'UNKNOWN',
    ...settleSplits({
      securityKey,
      basis: 'UNKNOWN',
      resolved: adjustments.filter(adjustment => adjustment.ratioReadCleanly),
      unconfirmedRatios: adjustments.filter(adjustment => !adjustment.ratioReadCleanly),
      splits: params.splits,
      rejected: params.rejected ?? [],
    }),
    restatementOrder: new Map(),
    unexplainedRestatements: unexplainedOf(params.restatements, securityKey),
  };
}

/** A key's own splits, oldest first */
const ownSplits = (splits: readonly SecuritySplit[], securityKey: string) =>
  splits
    .filter(split => split.securityKey === securityKey)
    .sort((a, b) => compareTimelessDates(a.date, b.date));

/** A key's restatements that rewrote its history for something no split explains */
const unexplainedOf = (
  restatements: readonly PriceRestatement[] | undefined,
  securityKey: string,
) =>
  (restatements ?? [])
    .filter(restatement => restatement.securityKey === securityKey)
    .filter(isUnexplainedRewrite);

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
function bookingDateOf(
  split: { date: TimelessDateString; bookings: readonly SplitBooking[] },
  accountKey: string | undefined,
): TimelessDateString {
  if (accountKey == null) {
    return split.date;
  }
  return split.bookings.find(booking => booking.accountKey === accountKey)?.date ?? split.date;
}

/**
 * Whether a stored price is on the basis after a split (its units are the units after it), or null
 * when that is not known. A price dated on or after the split's booking is after the split took
 * effect. Before the booking:
 *
 * - A real price (every Tel Aviv price, and a LAST_KNOWN one, which the bank never rewrites) is
 *   after the split from the day it took effect (`SplitAdjustment.effectiveDate`). Without that
 *   day, a real price in the `SPLIT_EFFECTIVE_WINDOW_DAYS` before the booking is not known (the
 *   split may already have taken effect), and an older one is from before the split.
 * - A foreign HISTORY price is on that basis when the bank rewrote it (see `isAdjustedFor`).
 * - Where the key trades is unknown: not known.
 */
function isAfterSplit(
  plan: KeySplitAdjustments,
  split: SplitAdjustment,
  price: AdjustablePrice,
): boolean | null {
  if (compareTimelessDates(price.date, split.date) >= 0) {
    return true;
  }
  if (plan.basis === 'UNKNOWN') {
    return null;
  }
  if (plan.basis === 'FOREIGN' && price.source === 'HISTORY') {
    return isAdjustedFor(plan, split, price);
  }
  if (split.effectiveDate != null) {
    return compareTimelessDates(price.date, split.effectiveDate) >= 0;
  }
  const windowStart = addDaysToTimelessDate(split.date, -SPLIT_EFFECTIVE_WINDOW_DAYS);
  return compareTimelessDates(price.date, windowStart) >= 0 ? null : false;
}

/**
 * Whether a stored price is on the basis after a split that is not resolved (see
 * `UnresolvedSplit`), or null when that is not known: after it from its booking, not known from
 * `priceBasisUnknownFrom` (or at all, when that is null), before it earlier.
 */
function isAfterUnresolvedSplit(split: UnresolvedSplit, price: AdjustablePrice): boolean | null {
  if (compareTimelessDates(price.date, split.date) >= 0) {
    return true;
  }
  if (
    split.priceBasisUnknownFrom == null ||
    compareTimelessDates(price.date, split.priceBasisUnknownFrom) >= 0
  ) {
    return null;
  }
  return false;
}

/**
 * Whether an account's units on `valuationDate` mix the bases before and after a split: the
 * account traded between the split taking effect and its booking, and the ratio was read off an
 * earlier holding (`SplitBooking.unitsUncertainFrom`)
 */
function unitsUncertainOn(
  split: { bookings: readonly SplitBooking[] },
  accountKey: string,
  valuationDate: TimelessDateString,
): boolean {
  const booking = split.bookings.find(candidate => candidate.accountKey === accountKey);
  return (
    booking?.unitsUncertainFrom != null &&
    compareTimelessDates(valuationDate, booking.unitsUncertainFrom) >= 0 &&
    compareTimelessDates(valuationDate, booking.date) < 0
  );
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
 * stored price is on the basis after it as `isAfterSplit` decides: from that earliest booking; for
 * a foreign HISTORY price, when the bank rewrote it; for a real price, from the day the split took
 * effect. Where the two differ, the ratio converts: times the ratio when the account still holds
 * the units from before (a real price from the booking lag, or a rewritten one), divided by it
 * when the price is from before a split the account has booked by the valuation date (a price
 * older than the split). When the price's basis is not known, the split is left out and the result
 * unconfirmed.
 *
 * The result is unconfirmed too while the account's units mix both bases
 * (`SplitBooking.unitsUncertainFrom`; only with an account), for a HISTORY price dated within
 * what an unexplained rewrite changed (see `unexplainedRestatements`), and wherever an unresolved
 * split (`unresolvedSplits`: a rejected one, one whose ratio is not confirmed, one booked under
 * another key) lies between the price and the units: the price's side of it is not known, or is
 * not the side the account's units are on at the valuation date, or the units mix both sides
 * (`SplitBooking.unitsUncertainFrom`, as for a resolved split). Such a split never changes the
 * factor.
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
    if (accountKey != null && unitsUncertainOn(split, accountKey, valuationDate)) {
      confirmed = false;
    }
    const priceAfter = isAfterSplit(plan, split, price);
    if (priceAfter == null) {
      confirmed = false;
      continue;
    }
    const holdingAfter = compareTimelessDates(bookingDateOf(split, accountKey), valuationDate) <= 0;
    if (priceAfter && !holdingAfter) {
      splitFactor *= split.ratio;
    } else if (!priceAfter && holdingAfter) {
      splitFactor /= split.ratio;
    }
  }
  for (const split of plan.unresolvedSplits) {
    // the ratio is not known: nothing is converted, and the value is confirmed only where the price
    // and the account's units are known to be on the same side of the split
    if (accountKey != null && unitsUncertainOn(split, accountKey, valuationDate)) {
      confirmed = false;
    }
    const priceAfter = isAfterUnresolvedSplit(split, price);
    const holdingAfter = compareTimelessDates(bookingDateOf(split, accountKey), valuationDate) <= 0;
    if (priceAfter !== holdingAfter) {
      confirmed = false;
    }
  }
  return { splitFactor, confirmed };
}

/**
 * What to multiply a stored price by to get the real price on its date, and whether that is
 * settled: the price of a unit as it was on that date.
 *
 * The factor is the product of the ratios of the key's splits booked after the price's date for
 * which the price is on the basis after the split (see `isAfterSplit`). It is not confirmed while
 * that is not known for a split booked after the date; such a split is left out of the factor. An
 * unresolved split booked after the date leaves it unconfirmed unless the price is known to be from
 * before it (see `adjustPriceForHolding`).
 *
 * Splits count from their earliest booking, like the units derived from executions. So a real
 * price from between a split taking effect and its booking (a LAST_KNOWN one, or any Tel Aviv one)
 * is multiplied back to the units before it, as a rewritten foreign HISTORY price is.
 */
export function adjustStoredPrice(
  plan: KeySplitAdjustments,
  price: AdjustablePrice,
): SplitAdjustmentResult {
  return adjustPriceForHolding(plan, price, price.date);
}
