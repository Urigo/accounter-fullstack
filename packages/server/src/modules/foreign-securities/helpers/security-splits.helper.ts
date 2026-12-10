import { SecurityTradeType, SecurityTransactionType } from '../../../shared/enums.js';
import {
  instantToTimelessDate,
  timelessDateToTenantInstant,
} from '../../../shared/helpers/tenant-timezone.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
  differenceInTimelessDays,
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
 * A reverse split is taken to be the mirror image: a transfer out of the account under corporate
 * events, at price 0, leaving held ÷ N units. None has been seen yet, so only that exact shape is
 * accepted.
 *
 * Detection is strict, because a wrong ratio silently rescales every earlier price. A candidate is
 * dropped, and the split not used, when:
 * - a transfer of the same units in the opposite direction pairs with it: a holding moving between
 *   the owner's accounts (`TRANSFER_PAIRING_WINDOW_DAYS`, as the FIFO cost basis pairs them);
 * - the account held nothing of the security before the booking date;
 * - the units are not a whole multiple of what the account held (for a reverse split: what the
 *   account held is not a whole multiple of what is left);
 * - the same account has corporate-event transfers both in and out of the security on that date,
 *   which reads as an exchange of units rather than a split;
 * - the accounts that booked a split of the same security within the pairing window disagree on
 *   the ratio.
 *
 * Accounts that book the same split on different days, within the pairing window and at the same
 * ratio, give one split, dated at the earliest booking.
 */

/** What split detection reads of an execution */
export type SplitExecution = CancellableExecution &
  Pick<SecurityExecutionRow, 'transaction_type' | 'trade_price'>;

export type SecuritySplit = {
  /** The Poalim key the split was booked under */
  securityKey: string;
  /** The bank's booking date: the date the split counts from */
  date: TimelessDateString;
  /** Units after the split over units before: 2 for a 2-for-1 split, 0.1 for a 1-for-10 one */
  ratio: number;
  /** The executions the split was read off, one per account */
  executionIds: string[];
};

/** Fractional units (funds, ETFs) leave float residue; anything below this counts as nothing */
const UNITS_EPSILON = 1e-6;

/** How far a multiple may be from a whole number and still count as one */
const RATIO_EPSILON = 1e-6;

const CORPORATE_EVENTS = transactionTypeToRaw[SecurityTransactionType.PaymentsAndCorporateActions];
const PLAIN_TRANSFER_IN = tradeTypeToRaw[SecurityTradeType.TransferIn];
const PLAIN_TRANSFER_OUT = tradeTypeToRaw[SecurityTradeType.TransferOut];

const TRANSFERS_IN = new Set([SecurityTradeType.TransferIn, SecurityTradeType.TransferInTwoSided]);
const TRANSFERS_OUT = new Set([
  SecurityTradeType.TransferOut,
  SecurityTradeType.TransferOutTwoSided,
]);

type Direction = 'IN' | 'OUT';

type Candidate = {
  execution: SplitExecution;
  direction: Direction;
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
 * The shape of a split booking: a plain transfer under corporate events at price 0. A missing
 * price is not taken for 0.
 */
function splitCandidateOf(execution: SplitExecution): Candidate | null {
  if (execution.transaction_type !== CORPORATE_EVENTS) {
    return null;
  }
  if (execution.trade_price == null || Number(execution.trade_price) !== 0) {
    return null;
  }
  const units = toUnits(execution.nv);
  if (units <= UNITS_EPSILON) {
    return null;
  }
  if (execution.trade_type === PLAIN_TRANSFER_IN) {
    return { execution, direction: 'IN', units };
  }
  if (execution.trade_type === PLAIN_TRANSFER_OUT) {
    return { execution, direction: 'OUT', units };
  }
  return null;
}

/**
 * Whether another of the owner's accounts has a transfer of the same units the other way that
 * pairs with the candidate: the out on or up to the pairing window before the in.
 */
function isPairedTransfer(candidate: Candidate, executions: readonly SplitExecution[]): boolean {
  const { execution, direction, units } = candidate;
  const accountKey = executionAccountKey(execution);
  return executions.some(other => {
    if (other.id === execution.id || executionAccountKey(other) === accountKey) {
      return false;
    }
    const tradeType = tryToSecurityTradeType(other.trade_type);
    if (!tradeType) {
      return false;
    }
    const opposite = direction === 'IN' ? TRANSFERS_OUT : TRANSFERS_IN;
    if (!opposite.has(tradeType) || Math.abs(toUnits(other.nv) - units) > UNITS_EPSILON) {
      return false;
    }
    const [outDate, inDate] =
      direction === 'IN'
        ? [other.trade_date, execution.trade_date]
        : [execution.trade_date, other.trade_date];
    return (
      compareTimelessDates(inDate, outDate) >= 0 &&
      compareTimelessDates(inDate, addDaysToTimelessDate(outDate, TRANSFER_PAIRING_WINDOW_DAYS)) <=
        0
    );
  });
}

/** Units the account held of the security at the start of `date` */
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
function accountRatio(direction: Direction, held: number, units: number): number | null {
  if (held <= UNITS_EPSILON) {
    return null;
  }
  if (direction === 'IN') {
    const multiple = wholeNumberOf(units / held);
    return multiple == null ? null : 1 + multiple;
  }
  const remaining = held - units;
  if (remaining <= UNITS_EPSILON) {
    return null;
  }
  const divisor = wholeNumberOf(held / remaining);
  return divisor == null || divisor < 2 ? null : 1 / divisor;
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
    const directions = new Set(candidates.map(candidate => candidate.direction));
    if (directions.size !== 1) {
      // units both in and out on one day: an exchange, not a split
      continue;
    }
    const [{ execution, direction }] = candidates;
    const accountKey = executionAccountKey(execution);
    const held = unitsHeldBefore(
      executions.filter(other => executionAccountKey(other) === accountKey),
      execution.trade_date,
    );
    const units = candidates.reduce((sum, candidate) => sum + candidate.units, 0);
    const ratio = accountRatio(direction, held, units);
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
 * The accounts' bookings of one split as one split. Bookings of the same key within the pairing
 * window of each other are one event; if their ratios disagree, it is dropped.
 */
function mergeAccountSplits(accountSplits: AccountSplit[]): SecuritySplit[] {
  const sorted = [...accountSplits].sort(
    (a, b) => compareTimelessDates(a.date, b.date) || a.accountKey.localeCompare(b.accountKey),
  );

  const events: AccountSplit[][] = [];
  for (const split of sorted) {
    const current = events.at(-1);
    if (
      current &&
      compareTimelessDates(
        split.date,
        addDaysToTimelessDate(current[0].date, TRANSFER_PAIRING_WINDOW_DAYS),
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
      // the same account booked twice within the window: no way to tell one split from two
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
  /** When the rewrite was first detected */
  detectedAt: Date;
  /** The latest date whose stored price differed from the bank's new one */
  lastChangedDate: TimelessDateString | null;
  /** The median of new ÷ stored over the dates that differ */
  impliedRatio: number | null;
};

/** A split, with the restatement that recorded the bank's rewrite of the history for it, if any */
export type SplitRewrite = SecuritySplit & { restatement: PriceRestatement | null };

/** A restatement matches a split when its implied ratio is within this share of 1 ÷ the ratio */
export const RESTATEMENT_RATIO_TOLERANCE = 0.01;

/** ... and it was first detected no more than this many days before or after the booking date */
export const RESTATEMENT_WINDOW_DAYS = 30;

/**
 * Each split with the restatement that recorded the bank's rewrite of the history for it.
 *
 * A restatement matches a split of the same key when its implied ratio is within
 * `RESTATEMENT_RATIO_TOLERANCE` of 1 ÷ the split's ratio (the bank divides earlier prices by the
 * ratio) and it was first detected from `RESTATEMENT_WINDOW_DAYS` before the booking date to as
 * many days after it, in the tenant's time zone. A restatement with another ratio is some other
 * rewrite, and is ignored.
 *
 * A split takes the matching restatement detected closest to its booking, and a restatement goes to
 * one split at most. Pairs are made closest first, so when two splits match the same restatement,
 * the one booked closer to its detection gets it, and the other takes its next closest match.
 */
export function matchSplitRestatements(
  splits: readonly SecuritySplit[],
  restatements: readonly PriceRestatement[],
  timeZone?: string,
): SplitRewrite[] {
  const candidates: { split: number; restatement: PriceRestatement; distance: number }[] = [];
  for (const [index, split] of splits.entries()) {
    const booking = timelessDateToTenantInstant(split.date, timeZone);
    const expected = 1 / split.ratio;
    for (const restatement of restatements) {
      if (
        restatement.securityKey !== split.securityKey ||
        restatement.impliedRatio == null ||
        Math.abs(restatement.impliedRatio - expected) > RESTATEMENT_RATIO_TOLERANCE * expected
      ) {
        continue;
      }
      const detectedOn = instantToTimelessDate(restatement.detectedAt, timeZone);
      if (Math.abs(differenceInTimelessDays(detectedOn, split.date)) > RESTATEMENT_WINDOW_DAYS) {
        continue;
      }
      candidates.push({
        split: index,
        restatement,
        distance: Math.abs(restatement.detectedAt.getTime() - booking.getTime()),
      });
    }
  }

  candidates.sort(
    (a, b) =>
      a.distance - b.distance ||
      a.split - b.split ||
      a.restatement.id.localeCompare(b.restatement.id),
  );
  const matched = new Map<number, PriceRestatement>();
  const taken = new Set<string>();
  for (const candidate of candidates) {
    if (matched.has(candidate.split) || taken.has(candidate.restatement.id)) {
      continue;
    }
    matched.set(candidate.split, candidate.restatement);
    taken.add(candidate.restatement.id);
  }

  return splits.map((split, index) => ({ ...split, restatement: matched.get(index) ?? null }));
}

/**
 * Whether a stored price is on the basis the bank adjusted for a split, so that it must be
 * multiplied by the split's ratio to get the real price on its date.
 *
 * - A price for the booking date or later: the split does not apply.
 * - With the split's restatement: adjusted when it is dated after the last date the restatement
 *   found changed (a post-split price, whenever it was written), or was written at or after the
 *   restatement was detected (once the bank had rewritten the history). A price the user kept by
 *   skipping the restatement fails both, and is the real price.
 * - Without one: adjusted. This assumes nothing of the key was stored before the bank rewrote the
 *   history, since the overlap the scraper re-fetches on every run would otherwise have detected
 *   the rewrite. That holds for a first fetch after the split; it is an open item of the plan
 *   (`docs/security-prices/plan.md`, decision 6).
 */
function isAdjustedFor(
  rewrite: SplitRewrite,
  price: { date: TimelessDateString; fetchedAt: Date },
): boolean {
  if (compareTimelessDates(price.date, rewrite.date) >= 0) {
    return false;
  }
  const { restatement } = rewrite;
  if (!restatement) {
    return true;
  }
  return (
    (restatement.lastChangedDate != null &&
      compareTimelessDates(price.date, restatement.lastChangedDate) > 0) ||
    price.fetchedAt.getTime() >= restatement.detectedAt.getTime()
  );
}

/**
 * What to multiply a stored price by to get the real price on its date: the product of the
 * ratios of the key's splits booked after that date for which the price is on the adjusted basis
 * (see `isAdjustedFor`). 1 when there are none.
 *
 * Only for a security whose history the bank rewrites after a split (a foreign one); a Tel Aviv
 * price is real on both sides of a split and must not be multiplied.
 */
export function splitFactorOf(
  rewrites: readonly SplitRewrite[],
  price: { securityKey: string; date: TimelessDateString; fetchedAt: Date },
): number {
  return rewrites
    .filter(rewrite => rewrite.securityKey === price.securityKey && isAdjustedFor(rewrite, price))
    .reduce((factor, rewrite) => factor * rewrite.ratio, 1);
}
