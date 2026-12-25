import { addMonthsToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';

/**
 * Recurring counterparties: which businesses bill on a regular cadence, and which of their expected
 * periods are missing a charge or its document.
 *
 * Nothing is stored about a counterparty being recurring. The rule below decides it from the
 * charges alone, each time it is asked.
 *
 * ## The rule
 *
 * The input is the expense charges of one counterparty: each one's date, amount and currency, and
 * whether it needs a document and has none.
 *
 * **Schedule.** A schedule is a cadence and a day: an expected date every 1, 2, 3 or 12 months
 * (monthly, bi-monthly, quarterly, yearly) on the same day of the month, or on the last day of a
 * month that is shorter. A charge is _on schedule_ when it is within the cadence's tolerance of an
 * expected date, before or after it.
 *
 * **Recurring.** The counterparty is recurring at a cadence when some schedule passes both tests
 * over its history: the last N expected dates up to its latest payment.
 *
 * 1. Minimum history: at least M of the N expected dates have a payment on schedule.
 * 2. One payment a period: the payments in that stretch that are off schedule are at most half as
 *    many as those on schedule. A shop that is paid a few times every month has a payment near any
 *    day of the month, and this test is what keeps it out.
 *
 * | cadence    | every     | tolerance | history (M of N) | stopped after |
 * | ---------- | --------- | --------- | ---------------- | ------------- |
 * | monthly    | 1 month   | 5 days    | 4 of 6           | 3 misses      |
 * | bi-monthly | 2 months  | 7 days    | 4 of 6           | 3 misses      |
 * | quarterly  | 3 months  | 10 days   | 3 of 4           | 2 misses      |
 * | yearly     | 12 months | 15 days   | 2 of 3           | 2 misses      |
 *
 * The cadences are tried from the shortest and the first that passes is the answer, since a monthly
 * counterparty passes every longer cadence too. Within a cadence the day of each payment is tried
 * as the schedule's day: the schedule with the most expected dates on schedule wins, then the one
 * its payments are closest to, then the one of the latest payment.
 *
 * **Periods.** Each expected date stands for a period: the days nearer to it than to the expected
 * date before or after it (a day halfway between two goes to the later). A charge belongs to the
 * period it falls in, on schedule or not, so a payment that came ten days late is still that
 * period's charge.
 *
 * **Due.** A period is due once `asOf` is past its expected date by more than the tolerance.
 * `asOf` is the day the caller's data reaches, which can be before today: a charge is not missing
 * on days the account it is paid from has not been imported for.
 *
 * **Stopped.** When the latest due periods have no charge, as many in a row as the table says, the
 * counterparty has stopped. It is then not recurring and nothing is reported for it, so a
 * cancelled subscription leaves the list by itself.
 *
 * **Missing.** Otherwise the due periods are reported, among the N of the history and those after
 * them, when they have:
 *
 * - no charge at all (`NO_CHARGE`). A period before the counterparty's first payment is skipped:
 *   it had not started yet.
 * - charges, none of which has the document it needs (`NO_DOCUMENT`). One documented charge in the
 *   period is enough. That covers an invoice that arrived and waits to be matched with its payment:
 *   the caller passes it as an `unpaid` charge, which counts for its period and is left out of the
 *   two tests above, as it is dated by the document and not by a payment.
 *
 * Periods before the history are not looked at. A charge there that lacks its document is still
 * reported by the charge's own validation (`MissingChargeInfo.DOCUMENTS`).
 */

export type RecurringCadence = 'MONTHLY' | 'BIMONTHLY' | 'QUARTERLY' | 'YEARLY';

export type MissingRecurringChargeKind = 'NO_CHARGE' | 'NO_DOCUMENT';

export type CadenceRule = {
  cadence: RecurringCadence;
  /** Months from one expected date to the next */
  months: number;
  /**
   * Days before or after an expected date within which a payment is on schedule. Also how long
   * after the expected date a period is waited for before it is due.
   */
  toleranceDays: number;
  /** N: how many expected dates, back from the latest payment, the history is tested on */
  historyPeriods: number;
  /** M: how many of them need a payment on schedule */
  minOnSchedule: number;
  /** This many due periods in a row with no charge, and the counterparty has stopped */
  stoppedAfterMisses: number;
};

/** The cadences, shortest first: the order they are tried in */
export const CADENCE_RULES: readonly CadenceRule[] = [
  {
    cadence: 'MONTHLY',
    months: 1,
    toleranceDays: 5,
    historyPeriods: 6,
    minOnSchedule: 4,
    stoppedAfterMisses: 3,
  },
  {
    cadence: 'BIMONTHLY',
    months: 2,
    toleranceDays: 7,
    historyPeriods: 6,
    minOnSchedule: 4,
    stoppedAfterMisses: 3,
  },
  {
    cadence: 'QUARTERLY',
    months: 3,
    toleranceDays: 10,
    historyPeriods: 4,
    minOnSchedule: 3,
    stoppedAfterMisses: 2,
  },
  {
    cadence: 'YEARLY',
    months: 12,
    toleranceDays: 15,
    historyPeriods: 3,
    minOnSchedule: 2,
    stoppedAfterMisses: 2,
  },
];

/**
 * How many months of charges before `asOf` the rule can read, at most. The period of the latest
 * payment of a counterparty that has not stopped is less than `stoppedAfterMisses` periods old,
 * the rest of the history is `historyPeriods - 1` periods before it, and one more period holds the
 * payment before a gap in the oldest of them. The extra month covers the tolerances.
 */
export const RECURRING_HISTORY_MONTHS =
  Math.max(
    ...CADENCE_RULES.map(rule => (rule.stoppedAfterMisses + rule.historyPeriods) * rule.months),
  ) + 1;

/** One expense charge of the counterparty */
export type RecurringChargeInput = {
  id: string;
  /** The day it was paid, or the day of its document for an `unpaid` charge */
  date: TimelessDateString;
  /** What it cost, as a positive number */
  amount: number;
  currency: string;
  /** The charge needs a document and has none */
  missingDocument: boolean;
  /**
   * The charge has a document of the counterparty and no payment to it yet. It counts for the
   * period it falls in, and schedules are fitted to payments only.
   */
  unpaid?: boolean;
};

export type MissingRecurringPeriod<T extends RecurringChargeInput = RecurringChargeInput> = {
  kind: MissingRecurringChargeKind;
  /** The day the charge of this period was expected on */
  expectedDate: TimelessDateString;
  /**
   * `NO_CHARGE`: the latest payment before the expected date. `NO_DOCUMENT`: the charge of the
   * period that has no document, the nearest to the expected date when there are several.
   */
  lastCharge: T;
};

export type RecurringSchedule<T extends RecurringChargeInput = RecurringChargeInput> = {
  cadence: RecurringCadence;
  /** The median of the payments on schedule in the history that are in `currency` */
  usualAmount: number;
  /** The currency of the latest payment on schedule */
  currency: string;
  /** The due periods with no charge or no document, oldest first */
  missing: MissingRecurringPeriod<T>[];
};

const DAY_IN_MS = 24 * 60 * 60 * 1000;

/** Days since 1970-01-01, so that two dates are subtracted as numbers */
function toDayNumber(date: TimelessDateString): number {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / DAY_IN_MS;
}

function monthNumber(date: TimelessDateString): number {
  const [year, month] = date.split('-').map(Number);
  return year * 12 + month - 1;
}

type DatedCharge<T> = { charge: T; day: number };

type ExpectedDate = { date: TimelessDateString; day: number };

type Fit<T> = {
  rule: CadenceRule;
  /** A payment whose day the schedule is on */
  anchor: TimelessDateString;
  /** Which expected date, in steps of `rule.months` from the anchor, ends the history */
  lastStep: number;
  /** How many expected dates of the history have a payment on schedule */
  periodsOnSchedule: number;
  /** How far the payment nearest to each of those expected dates is from it, in days, added up */
  deviation: number;
  /** The payments on schedule in the history, latest first */
  onSchedule: DatedCharge<T>[];
};

function expectedDate(anchor: TimelessDateString, rule: CadenceRule, step: number): ExpectedDate {
  const date = addMonthsToTimelessDate(anchor, step * rule.months);
  return { date, day: toDayNumber(date) };
}

/**
 * The schedule of this cadence that fits the payments best, or null when none passes the two
 * tests. `payments` are sorted by day.
 */
function fitSchedule<T extends RecurringChargeInput>(
  payments: readonly DatedCharge<T>[],
  rule: CadenceRule,
): Fit<T> | null {
  const latest = payments[payments.length - 1];
  // No payment is later, so the history ends at the last expected date the latest payment can
  // still be on schedule for.
  const horizon = latest.day + rule.toleranceDays;
  // A schedule that passes has a payment on schedule in the history, and that payment's own day
  // gives a schedule at least as good. So only the payments of the history are tried.
  const earliestAnchor =
    toDayNumber(addMonthsToTimelessDate(latest.charge.date, -rule.historyPeriods * rule.months)) -
    rule.toleranceDays;

  let best: Fit<T> | null = null;
  const tried = new Set<string>();
  for (let index = payments.length - 1; index >= 0; index--) {
    const anchor = payments[index];
    if (anchor.day < earliestAnchor) {
      break;
    }
    // Two payments on the same day of the month, a whole number of periods apart, give one schedule
    const schedule = `${anchor.charge.date.slice(8)}:${monthNumber(anchor.charge.date) % rule.months}`;
    if (tried.has(schedule)) {
      continue;
    }
    tried.add(schedule);

    let lastStep =
      Math.floor(
        (monthNumber(latest.charge.date) - monthNumber(anchor.charge.date)) / rule.months,
      ) + 1;
    while (expectedDate(anchor.charge.date, rule, lastStep).day > horizon) {
      lastStep--;
    }
    const history: ExpectedDate[] = [];
    for (let step = lastStep - rule.historyPeriods + 1; step <= lastStep; step++) {
      history.push(expectedDate(anchor.charge.date, rule, step));
    }

    const stretchStart = history[0].day - rule.toleranceDays;
    const nearestByPeriod = new Array<number | undefined>(history.length).fill(undefined);
    const onSchedule: DatedCharge<T>[] = [];
    let inStretch = 0;
    for (let i = payments.length - 1; i >= 0 && payments[i].day >= stretchStart; i--) {
      inStretch++;
      let distance = Infinity;
      let period = -1;
      for (const [historyIndex, expected] of history.entries()) {
        const days = Math.abs(payments[i].day - expected.day);
        if (days < distance) {
          distance = days;
          period = historyIndex;
        }
      }
      if (distance <= rule.toleranceDays) {
        onSchedule.push(payments[i]);
        nearestByPeriod[period] = Math.min(nearestByPeriod[period] ?? Infinity, distance);
      }
    }

    const distances = nearestByPeriod.filter(distance => distance !== undefined);
    const periodsOnSchedule = distances.length;
    const offSchedule = inStretch - onSchedule.length;
    if (periodsOnSchedule < rule.minOnSchedule || offSchedule * 2 > onSchedule.length) {
      continue;
    }
    const deviation = distances.reduce((sum, distance) => sum + distance, 0);
    // Anchors are tried from the latest, so an equal fit keeps the schedule of the later payment
    if (
      !best ||
      periodsOnSchedule > best.periodsOnSchedule ||
      (periodsOnSchedule === best.periodsOnSchedule && deviation < best.deviation)
    ) {
      best = {
        rule,
        anchor: anchor.charge.date,
        lastStep,
        periodsOnSchedule,
        deviation,
        onSchedule,
      };
    }
  }
  return best;
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Math.round(value * 100) / 100;
}

/**
 * Decides whether a counterparty is recurring from its expense charges, and which of its due
 * periods have no charge or no document. The rule is in the comment at the top of this file.
 *
 * @param charges the expense charges of one counterparty, in any order
 * @param asOf the day the data reaches: periods are due relative to it
 * @returns null when the counterparty is not recurring or has stopped. Otherwise its schedule,
 *   whose `missing` is empty when nothing is.
 */
export function detectRecurringSchedule<T extends RecurringChargeInput>(
  charges: readonly T[],
  asOf: TimelessDateString,
): RecurringSchedule<T> | null {
  const dated = charges
    .map(charge => ({ charge, day: toDayNumber(charge.date) }))
    .sort((a, b) => a.day - b.day);
  const payments = dated.filter(({ charge }) => !charge.unpaid);
  if (payments.length < 2) {
    return null;
  }

  let fit: Fit<T> | null = null;
  for (const rule of CADENCE_RULES) {
    fit = fitSchedule(payments, rule);
    if (fit) {
      break;
    }
  }
  if (!fit) {
    return null;
  }
  const { rule, anchor, lastStep } = fit;
  const asOfDay = toDayNumber(asOf);

  // The periods to look at: those of the history and every later one that is due. One more on each
  // side takes the charges that are nearer to it than to a period that is looked at.
  type Period = ExpectedDate & { due: boolean; charges: DatedCharge<T>[] };
  const periods: Period[] = [];
  for (let step = lastStep - rule.historyPeriods; ; step++) {
    const expected = expectedDate(anchor, rule, step);
    const due = expected.day + rule.toleranceDays < asOfDay;
    periods.push({ ...expected, due, charges: [] });
    const afterHistory = step - lastStep;
    // More due periods after the history than this, and the counterparty has stopped whatever the
    // rest holds: at most the first of them can have a charge.
    if (afterHistory > 0 && (!due || afterHistory > rule.stoppedAfterMisses)) {
      break;
    }
  }

  for (const charge of dated) {
    if (charge.day < periods[0].day) {
      continue;
    }
    // Halfway between two expected dates, the charge goes to the later one: an invoice comes
    // before its payment more often than after it.
    let nearest = periods[0];
    for (const period of periods) {
      if (Math.abs(charge.day - period.day) <= Math.abs(charge.day - nearest.day)) {
        nearest = period;
      }
    }
    nearest.charges.push(charge);
  }

  const lastCharged = periods.findLastIndex(period => period.charges.length > 0);
  const missesSince = periods.slice(lastCharged + 1).filter(period => period.due).length;
  if (missesSince >= rule.stoppedAfterMisses) {
    return null;
  }

  const missing: MissingRecurringPeriod<T>[] = [];
  // The first and the last period are the two extra ones
  for (const period of periods.slice(1, -1)) {
    if (!period.due) {
      continue;
    }
    if (period.charges.length === 0) {
      const before = payments.findLast(payment => payment.day < period.day);
      if (before) {
        missing.push({ kind: 'NO_CHARGE', expectedDate: period.date, lastCharge: before.charge });
      }
      continue;
    }
    if (period.charges.every(({ charge }) => charge.missingDocument)) {
      const nearest = period.charges.reduce((a, b) =>
        Math.abs(b.day - period.day) < Math.abs(a.day - period.day) ? b : a,
      );
      missing.push({ kind: 'NO_DOCUMENT', expectedDate: period.date, lastCharge: nearest.charge });
    }
  }

  const { currency } = fit.onSchedule[0].charge;
  return {
    cadence: rule.cadence,
    usualAmount: median(
      fit.onSchedule
        .filter(({ charge }) => charge.currency === currency)
        .map(({ charge }) => charge.amount),
    ),
    currency,
    missing,
  };
}
