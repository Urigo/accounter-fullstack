import type { TimelessDateString } from './dates.js';

/** The month before (`-1`) or after (`1`) `month` (`yyyy-MM`). */
export function shiftMonth(month: string, by: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The month a date falls in on this device's calendar, as `yyyy-MM`. */
export function monthOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** The first day of a `yyyy-MM` month. */
export function firstDayOf(month: string): TimelessDateString {
  return `${month}-01` as TimelessDateString;
}

/** The month that documents are issued for by default: the last full one. */
export function monthToBill(today = new Date()): string {
  return shiftMonth(monthOf(today), -1);
}

/** The month an address asks for (`?month=2026-12`), or the one to bill. */
export function readBillingMonth(searchParams: URLSearchParams, today = new Date()): string {
  const month = searchParams.get('month') ?? '';
  return /^20\d{2}-(0[1-9]|1[0-2])$/.test(month) ? month : monthToBill(today);
}
