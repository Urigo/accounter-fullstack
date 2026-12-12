import { PayrollInputError } from './errors.js';

/** A calendar month, `YYYY-MM`. */
export type YearMonth = string;
/** A calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;

const YM = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isYearMonth(value: unknown): value is YearMonth {
  return typeof value === 'string' && YM.test(value);
}

export function assertYearMonth(value: string, path = 'month'): void {
  if (!isYearMonth(value))
    throw new PayrollInputError(`${path}: "${value}" is not a YYYY-MM month`);
}

export function assertDate(value: string, path = 'date'): void {
  if (typeof value !== 'string' || !DATE.test(value)) {
    throw new PayrollInputError(`${path}: "${value}" is not a YYYY-MM-DD date`);
  }
}

export const yearOf = (m: YearMonth): number => Number(m.slice(0, 4));
export const monthOf = (m: YearMonth): number => Number(m.slice(5, 7));
export const toYearMonth = (year: number, month: number): YearMonth =>
  `${year}-${String(month).padStart(2, '0')}`;

export function addMonths(m: YearMonth, n: number): YearMonth {
  const index = yearOf(m) * 12 + (monthOf(m) - 1) + n;
  return toYearMonth(Math.floor(index / 12), (index % 12) + 1);
}

/** `b − a` in months. */
export function monthsBetween(a: YearMonth, b: YearMonth): number {
  return yearOf(b) * 12 + monthOf(b) - (yearOf(a) * 12 + monthOf(a));
}

export function daysInMonth(m: YearMonth): number {
  return new Date(Date.UTC(yearOf(m), monthOf(m), 0)).getUTCDate();
}

export function parseDate(d: IsoDate): { year: number; month: number; day: number } {
  assertDate(d);
  return { year: Number(d.slice(0, 4)), month: Number(d.slice(5, 7)), day: Number(d.slice(8, 10)) };
}

export const monthOfDate = (d: IsoDate): YearMonth => d.slice(0, 7);

/**
 * Age in whole years and months on a date. A person born on the 31st reaches the next month on the
 * last day of a shorter month.
 */
export function ageOn(birthDate: IsoDate, on: IsoDate): { years: number; months: number } {
  const b = parseDate(birthDate);
  const o = parseDate(on);
  let months = (o.year - b.year) * 12 + (o.month - b.month);
  const lastDay = daysInMonth(toYearMonth(o.year, o.month));
  if (o.day < Math.min(b.day, lastDay)) months -= 1;
  return { years: Math.floor(months / 12), months: months % 12 };
}

export function lastDayOf(m: YearMonth): IsoDate {
  return `${m}-${String(daysInMonth(m)).padStart(2, '0')}`;
}

export function firstDayOf(m: YearMonth): IsoDate {
  return `${m}-01`;
}

/** Whether a person reaches `years` + `months` of age on or before the last day of `m`. */
export function reachesAgeIn(birthDate: IsoDate, m: YearMonth, years: number, months = 0): boolean {
  const age = ageOn(birthDate, lastDayOf(m));
  return age.years * 12 + age.months >= years * 12 + months;
}

/** Days of `m` between `start` and `end` (inclusive), or the whole month when they are outside it. */
export function employedDaysInMonth(
  m: YearMonth,
  start?: IsoDate | null,
  end?: IsoDate | null,
): number {
  const total = daysInMonth(m);
  let from = 1;
  let to = total;
  if (start) {
    if (monthOfDate(start) > m) return 0;
    if (monthOfDate(start) === m) from = parseDate(start).day;
  }
  if (end) {
    if (monthOfDate(end) < m) return 0;
    if (monthOfDate(end) === m) to = parseDate(end).day;
  }
  return Math.max(0, to - from + 1);
}

/**
 * The cumulative-tax month count: months from January (or the month employment started in this
 * tax year) up to and including `m`.
 */
export function monthsCountedInTaxYear(m: YearMonth, startDate?: IsoDate | null): number {
  const january = toYearMonth(yearOf(m), 1);
  const start = startDate && monthOfDate(startDate) > january ? monthOfDate(startDate) : january;
  return Math.max(1, monthsBetween(start, m) + 1);
}
