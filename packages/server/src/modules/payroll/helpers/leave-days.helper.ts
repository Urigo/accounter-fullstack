import { GraphQLError } from 'graphql';
import type { YearMonth } from './month.helper.js';

/** The longest range one call may log, in calendar days. */
export const MAX_LEAVE_RANGE_DAYS = 62;

export type LeaveKind = 'VACATION' | 'SICK' | 'RESERVE';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function badInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

function toUtc(date: string): Date {
  if (!DATE_PATTERN.test(date)) {
    throw badInput(`A date must be YYYY-MM-DD, got "${date}"`);
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw badInput(`"${date}" is not a date`);
  }
  return parsed;
}

/**
 * The dates to log for `from`..`to`. A single date is logged as given. A range skips the weekend
 * of the worker's week: Friday and Saturday for a 5-day week, Saturday for a 6-day week (Israel).
 * Holidays are not skipped.
 */
export function leaveDatesInRange(
  from: string,
  to: string | null | undefined,
  workDaysPerWeek = 5,
) {
  const start = toUtc(from);
  if (!to || to === from) {
    return [from];
  }
  const end = toUtc(to);
  if (end < start) {
    throw badInput('"to" must not be before "from"');
  }
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (days > MAX_LEAVE_RANGE_DAYS) {
    throw badInput(`A range can hold at most ${MAX_LEAVE_RANGE_DAYS} days`);
  }
  const weekend = workDaysPerWeek >= 6 ? new Set([6]) : new Set([5, 6]);
  const dates: string[] = [];
  for (let step = 0; step < days; step++) {
    const day = new Date(start.getTime() + step * 86_400_000);
    if (!weekend.has(day.getUTCDay())) {
      dates.push(day.toISOString().slice(0, 10));
    }
  }
  if (dates.length === 0) {
    throw badInput('The range holds no working days');
  }
  return dates;
}

export function monthOfDate(date: string): YearMonth {
  return date.slice(0, 7) as YearMonth;
}

export function assertPortion(portion: number): void {
  if (portion !== 1 && portion !== 0.5) {
    throw badInput('portion must be 1 (a whole day) or 0.5 (a half day)');
  }
}

/** A month's totals, added up from its logged days. */
export function leaveTotals(
  days: ReadonlyArray<{ date: string; kind: string; portion: number }>,
  month: YearMonth,
) {
  const totals = { vacationDays: 0, sickDays: 0, reserveDays: 0 };
  for (const day of days) {
    if (monthOfDate(day.date) !== month) continue;
    if (day.kind === 'VACATION') totals.vacationDays += day.portion;
    else if (day.kind === 'SICK') totals.sickDays += day.portion;
    else if (day.kind === 'RESERVE') totals.reserveDays += day.portion;
  }
  return totals;
}
