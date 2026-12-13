import { GraphQLError } from 'graphql';

/** A calendar month as `YYYY-MM`, the key payroll uses everywhere (as `salaries.month` does). */
export type YearMonth = `${number}-${number}`;

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isYearMonth(value: string): value is YearMonth {
  return MONTH_PATTERN.test(value);
}

/** Validates a `YYYY-MM` argument; a `YYYY-MM-DD` date is cut to its month. */
export function parseYearMonth(value: string, argumentName = 'month'): YearMonth {
  const trimmed = value.trim();
  const candidate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed.slice(0, 7) : trimmed;
  if (!isYearMonth(candidate)) {
    throw new GraphQLError(`${argumentName} must be a month as YYYY-MM, got "${value}"`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return candidate;
}

export function yearOf(month: YearMonth): number {
  return Number(month.slice(0, 4));
}

export function monthNumberOf(month: YearMonth): number {
  return Number(month.slice(5, 7));
}

export function toYearMonth(year: number, monthNumber: number): YearMonth {
  return `${year}-${String(monthNumber).padStart(2, '0')}` as YearMonth;
}

export function previousMonth(month: YearMonth): YearMonth {
  const year = yearOf(month);
  const monthNumber = monthNumberOf(month);
  return monthNumber === 1 ? toYearMonth(year - 1, 12) : toYearMonth(year, monthNumber - 1);
}

export function nextMonth(month: YearMonth): YearMonth {
  const year = yearOf(month);
  const monthNumber = monthNumberOf(month);
  return monthNumber === 12 ? toYearMonth(year + 1, 1) : toYearMonth(year, monthNumber + 1);
}

/** Every month from `from` to `to`, both included; empty when `from` is after `to`. */
export function monthRange(from: YearMonth, to: YearMonth): YearMonth[] {
  const months: YearMonth[] = [];
  for (let month = from; month <= to; month = nextMonth(month)) {
    months.push(month);
  }
  return months;
}

export function monthsOfYear(year: number): YearMonth[] {
  return monthRange(toYearMonth(year, 1), toYearMonth(year, 12));
}

/** The month of a `YYYY-MM-DD` date (or a Date). */
export function monthOfDate(date: string | Date): YearMonth {
  const text = date instanceof Date ? date.toISOString().slice(0, 10) : date;
  return text.slice(0, 7) as YearMonth;
}

/** The current month in UTC. */
export function currentMonth(now: Date = new Date()): YearMonth {
  return monthOfDate(now);
}

/**
 * The version of an effective-dated fact that applies in `month`: the one with the latest
 * `effective_from` not after it. `null` when every version starts later.
 */
export function pickEffective<T extends { effective_from: string }>(
  versions: readonly T[],
  month: YearMonth,
): T | null {
  let picked: T | null = null;
  for (const version of versions) {
    if (
      version.effective_from <= month &&
      (!picked || version.effective_from > picked.effective_from)
    ) {
      picked = version;
    }
  }
  return picked;
}

/** Whether a worker is employed on any day of `month`. */
export function isEmployedInMonth(
  startDate: string | Date,
  endDate: string | Date | null,
  month: YearMonth,
): boolean {
  if (monthOfDate(startDate) > month) {
    return false;
  }
  return !endDate || monthOfDate(endDate) >= month;
}
