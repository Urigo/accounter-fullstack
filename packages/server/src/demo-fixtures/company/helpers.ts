import { makeUUID } from '../helpers/deterministic-uuid.js';

/**
 * Small pure helpers of the demo company: ids, dates, money and invented identity numbers.
 * Nothing here reads a clock or a random source, so the company is the same on every run.
 */

/** The id of a demo row, stable across runs: the same kind and key always give the same id. */
export function demoId(kind: string, key: string): string {
  return makeUUID(`demo-${kind}`, key);
}

/**
 * The id `seedAdminCore` gives an entity it creates for an owner (`ensureFinancialEntity`), so the
 * company can name the authority businesses and system tax categories without reading them back.
 */
export function coreEntityId(type: 'business' | 'tax_category', name: string, ownerId: string) {
  return makeUUID(type, `${name}:owner=${ownerId}`);
}

export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** A deterministic number in [0, 1) from a string: stands in for randomness. */
export function unit(seed: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 2_246_822_507);
  hash ^= hash >>> 13;
  return (hash >>> 0) / 4_294_967_296;
}

/** A deterministic whole number between `min` and `max`, both included. */
export function between(seed: string, min: number, max: number): number {
  return min + Math.floor(unit(seed) * (max - min + 1));
}

const DAY_MS = 86_400_000;

export function isoDate(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function lastDayOfMonth(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/**
 * The first day on or after `date` that an Israeli bank posts on: Friday and Saturday move to
 * Sunday.
 */
export function bankDay(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (weekday === 5) {
    return addDays(date, 2);
  }
  if (weekday === 6) {
    return addDays(date, 1);
  }
  return date;
}

/**
 * The check digit Israeli identity, company and deduction-file numbers share: digits weighted
 * 1, 2, 1, 2, …, the digits of each product summed, and the total a multiple of ten.
 */
function checkDigit(first8: string): number {
  let sum = 0;
  for (let index = 0; index < 8; index++) {
    const product = Number(first8[index]) * (index % 2 === 0 ? 1 : 2);
    sum += product > 9 ? product - 9 : product;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * An invented nine-digit number that passes the check digit, from its first eight digits.
 *
 * The demo company keeps to ranges nobody has been given a number in: `519…` for companies (the
 * registrar has not reached it), `4…` for people and `95190…` for deduction files. A number that
 * passes the check and sat in an issued range would be some real company's or person's.
 */
export function inventedNumber(first8: string): string {
  if (!/^\d{8}$/.test(first8)) {
    throw new Error(`An invented number starts from eight digits, got "${first8}"`);
  }
  return `${first8}${checkDigit(first8)}`;
}

export type DemoLocale = 'en' | 'he';

/** A piece of text in both interface languages. */
export type Text = { en: string; he: string };

export const text = (en: string, he: string): Text => ({ en, he });

const MONTHS: Text[] = [
  text('January', 'ינואר'),
  text('February', 'פברואר'),
  text('March', 'מרץ'),
  text('April', 'אפריל'),
  text('May', 'מאי'),
  text('June', 'יוני'),
  text('July', 'יולי'),
  text('August', 'אוגוסט'),
  text('September', 'ספטמבר'),
  text('October', 'אוקטובר'),
  text('November', 'נובמבר'),
  text('December', 'דצמבר'),
];

/** "November 2026" / "נובמבר 2026". */
export function monthLabel(year: number, month: number): Text {
  const name = MONTHS[month - 1]!;
  return text(`${name.en} ${year}`, `${name.he} ${year}`);
}

/** `2026-11`. */
export function yearMonth(year: number, month: number): `${number}-${number}` {
  return `${year}-${String(month).padStart(2, '0')}` as `${number}-${number}`;
}
