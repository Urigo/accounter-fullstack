import { SecurityTradeType, SecurityTransactionType } from '../../../shared/enums.js';
import { timelessDateToTenantInstant } from '../../../shared/helpers/tenant-timezone.js';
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
  /** When the rewrite was first detected: the order restatements are matched in */
  firstDetectedAt: Date;
  /** The latest date whose stored price differed from the bank's new one */
  lastChangedDate: TimelessDateString | null;
  /** The median of new ÷ stored over the dates that differ */
  impliedRatio: number | null;
};

/** A stored price, as much of it as the split adjustment reads */
export type AdjustablePrice = {
  securityKey: string;
  date: TimelessDateString;
  source: 'HISTORY' | 'LAST_KNOWN';
  /** The key's newest restatement when the row was written; null when the key had none */
  basisRestatementId: string | null;
};

/** A split, and what is known of the bank's rewrite of the stored history for it */
export type SplitAdjustment = SecuritySplit & {
  /** The restatement that recorded the rewrite for this split; null when none did */
  restatement: PriceRestatement | null;
  /**
   * Whether the rewrite is known to be in the stored prices: true with a restatement, and without
   * one when a HISTORY price of the key was written on or after the booking
   */
  confirmed: boolean;
};

/** The split adjustment of one Poalim key's stored prices */
export type KeySplitAdjustments = {
  securityKey: string;
  splits: SplitAdjustment[];
  /** Each restatement's place in detection order, by id: what "detected after" compares */
  restatementOrder: Map<string, number>;
};

/** A restatement matches splits whose ratios multiply to within this share of 1 ÷ its ratio */
export const RESTATEMENT_RATIO_TOLERANCE = 0.01;

const compareRestatements = (a: PriceRestatement, b: PriceRestatement) =>
  a.firstDetectedAt.getTime() - b.firstDetectedAt.getTime() || a.id.localeCompare(b.id);

/**
 * How one Poalim key's stored prices relate to its splits (`docs/security-prices/plan.md`,
 * decision 6).
 *
 * Matching: the restatements are taken in detection order, and each matches the earliest
 * consecutive splits, of those booked after its `lastChangedDate` and not matched yet, whose ratios
 * multiply to within `RESTATEMENT_RATIO_TOLERANCE` of 1 ÷ its implied ratio (the bank divides the
 * earlier prices by the ratio). That is one split, or several when one gap between scrapes spans
 * them. There is no time window, so a long gap still matches. A restatement that matches nothing,
 * such as a one-off correction by the bank, plays no part in valuation.
 *
 * A split no restatement matched is confirmed when a HISTORY price of the key was written on or
 * after its booking (the start of that day in the tenant's time zone): that scrape compared its
 * overlap with what was stored and found nothing to restate, so the bank had rewritten the
 * history before anything was stored.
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
  for (const restatement of restatements) {
    const { impliedRatio, lastChangedDate } = restatement;
    if (impliedRatio == null || !Number.isFinite(impliedRatio) || impliedRatio <= 0) {
      continue;
    }
    const target = 1 / impliedRatio;
    const eligible = splits
      .map((split, index) => ({ split, index }))
      .filter(
        ({ split, index }) =>
          matched[index] == null &&
          (lastChangedDate == null || compareTimelessDates(split.date, lastChangedDate) > 0),
      );
    run: for (let start = 0; start < eligible.length; start++) {
      let product = 1;
      for (let end = start; end < eligible.length; end++) {
        product *= eligible[end].split.ratio;
        if (Math.abs(product - target) <= RESTATEMENT_RATIO_TOLERANCE * target) {
          for (const { index } of eligible.slice(start, end + 1)) {
            matched[index] = restatement;
          }
          break run;
        }
      }
    }
  }

  return {
    securityKey,
    splits: splits.map((split, index) => {
      const restatement = matched[index];
      return {
        ...split,
        restatement,
        confirmed:
          restatement != null ||
          (latestHistoryWrittenAt != null &&
            latestHistoryWrittenAt.getTime() >=
              timelessDateToTenantInstant(split.date, timeZone).getTime()),
      };
    }),
    restatementOrder: new Map(restatements.map((restatement, index) => [restatement.id, index])),
  };
}

/**
 * Whether a stored HISTORY price dated before a split's booking is on the basis the bank adjusted
 * for it, or null when that is not known yet.
 *
 * - The split matched a restatement R: adjusted when the price was written under R or a
 *   restatement detected after it, or is dated after R's last changed date (a post-split price, or
 *   one not stored before the rewrite). A price kept when the user skipped R is the real price.
 * - It matched none and is confirmed: adjusted, whatever the price was written under.
 * - It matched none and nothing was written since the booking: not known.
 */
function isAdjustedFor(
  plan: KeySplitAdjustments,
  split: SplitAdjustment,
  price: AdjustablePrice,
): boolean | null {
  const { restatement } = split;
  if (!restatement) {
    return split.confirmed ? true : null;
  }
  if (
    restatement.lastChangedDate != null &&
    compareTimelessDates(price.date, restatement.lastChangedDate) > 0
  ) {
    return true;
  }
  if (price.basisRestatementId == null) {
    return false;
  }
  const writtenUnder = plan.restatementOrder.get(price.basisRestatementId);
  const matchedAt = plan.restatementOrder.get(restatement.id);
  return writtenUnder != null && matchedAt != null && writtenUnder >= matchedAt;
}

/**
 * What to multiply a stored price by to get the real price on its date, and whether that is
 * settled.
 *
 * The factor is the product of the ratios of the key's splits booked after the price's date for
 * which the price is on the adjusted basis. It is not confirmed while a split booked after the date
 * is still unknown (see `isAdjustedFor`); such a split is left out of the factor.
 *
 * A LAST_KNOWN price is always real. So is every price of a security whose history the bank does
 * not rewrite (a Tel Aviv one), which should not reach here.
 */
export function adjustStoredPrice(
  plan: KeySplitAdjustments,
  price: AdjustablePrice,
): { splitFactor: number; confirmed: boolean } {
  if (price.source !== 'HISTORY' || price.securityKey !== plan.securityKey) {
    return { splitFactor: 1, confirmed: true };
  }
  let splitFactor = 1;
  let confirmed = true;
  for (const split of plan.splits) {
    if (compareTimelessDates(price.date, split.date) >= 0) {
      continue;
    }
    const adjusted = isAdjustedFor(plan, split, price);
    if (adjusted == null) {
      confirmed = false;
    } else if (adjusted) {
      splitFactor *= split.ratio;
    }
  }
  return { splitFactor, confirmed };
}
