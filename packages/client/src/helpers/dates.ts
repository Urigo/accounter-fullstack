import { format } from 'date-fns';
import { dateLocale, language } from '../i18n/index.js';

export function formatTimelessDateString(date: Date): TimelessDateString {
  return format(date, 'yyyy-MM-dd') as TimelessDateString;
}

/**
 * Formats a `yyyy-mm-dd` calendar day for display (`dd/MM/yy` by default) straight from its parts,
 * without going through a `Date`, so no timezone can move it to another day.
 */
export function formatTimelessDate(
  date: TimelessDateString,
  pattern: 'dd/MM/yy' | 'dd/MM/yyyy' = 'dd/MM/yy',
): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${pattern === 'dd/MM/yy' ? year.slice(-2) : year}`;
}

const monthNames = {
  long: new Intl.DateTimeFormat(language === 'he' ? 'he-IL' : 'en-US', { month: 'long' }),
  short: new Intl.DateTimeFormat(language === 'he' ? 'he-IL' : 'en-US', { month: 'short' }),
};

/**
 * A month in the interface's language: `Oct 2026`, `October 2026` or `Oct '26`. Not date-fns'
 * `format`, which writes English month names unless it is given a locale table.
 */
export function formatMonthYear(date: Date, style: 'long' | 'short' | 'compact' = 'short'): string {
  const name = monthNames[style === 'long' ? 'long' : 'short'].format(date);
  const year = String(date.getFullYear());
  return style === 'compact' ? `${name} '${year.slice(-2)}` : `${name} ${year}`;
}

/** A calendar day in words: `December 31, 2025`, or `31 בדצמבר 2025`. */
export function formatLongDate(date: Date): string {
  return date.toLocaleDateString(dateLocale, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** The day after a `YYYY-MM-DD` date, computed in UTC so no time zone shifts it. */
export function dayAfter(date: string): TimelessDateString {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1))
    .toISOString()
    .slice(0, 10) as TimelessDateString;
}

/** The same day a year before a `YYYY-MM-DD` date (29 February goes to 1 March), in UTC. */
export function yearBefore(date: string): TimelessDateString {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(year - 1, month - 1, day))
    .toISOString()
    .slice(0, 10) as TimelessDateString;
}

type addZero<T> = T | 0;
type oneToFour = 1 | 2 | 3 | 4;
type oneToNine = oneToFour | 5 | 6 | 7 | 8 | 9;
type d = addZero<oneToNine>;
type YYYY = `20${addZero<oneToFour>}${d}`;
type MM = `0${oneToNine}` | `1${0 | 1 | 2}`;
type DD = `${0}${oneToNine}` | `${1 | 2}${d}` | `3${0 | 1}`;

export type TimelessDateString = `${YYYY}-${MM}-${DD}`;
