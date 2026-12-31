import { format, isSameDay, isSameYear, isValid, parse, parseISO, subDays } from 'date-fns';

/** The first letter as a sentence or a label starts, the rest as it is. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** `1 account`, `3 accounts`. */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

/** `Example Ltd`, `Example Ltd and Private Ltd`, `A, B and C`. */
export function joinWords(words: readonly string[]): string {
  if (words.length < 2) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** A run time, to the second: `42s`, `3m 05s`. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/** When something happened, as short as it can be said: `today, 13:58`, `28 Dec, 11:42`. */
export function formatMoment(value: string | number, now: Date = new Date()): string {
  const date = new Date(value);
  const time = format(date, 'HH:mm');
  if (isSameDay(date, now)) return `today, ${time}`;
  if (isSameDay(date, subDays(now, 1))) return `yesterday, ${time}`;
  return `${format(date, isSameYear(date, now) ? 'd MMM' : 'd MMM yyyy')}, ${time}`;
}

/** Each bank writes its dates its own way. */
const BANK_DATE_FORMATS = ['yyyy-MM-dd', 'yyyyMMdd', 'dd/MM/yyyy', 'dd/MM/yy'];

/** A bank's date, or undefined for one written in no known way. */
export function parseBankDate(raw: string): Date | undefined {
  const text = raw.trim();
  const readings = [
    ...BANK_DATE_FORMATS.map(pattern => parse(text, pattern, new Date())),
    parseISO(text),
  ];
  // `parse` reads "28/12/26" as the year 26 with a four-digit pattern.
  return readings.find(reading => isValid(reading) && reading.getFullYear() > 1900);
}

/** A bank's date as `28 Dec 2026`. One written in no known way is shown as it came. */
export function formatBankDate(raw: string): string {
  const date = parseBankDate(raw);
  return date ? format(date, 'd MMM yyyy') : raw;
}

const AMOUNT = /^(-?\d+(?:\.\d+)?)(?: ([A-Z]{3}))?$/;

/** `1234.5` as `1,234.50`, keeping a currency after it. Anything else is shown as it came. */
export function formatAmount(raw: string): string {
  const match = AMOUNT.exec(raw.trim());
  if (!match) return raw;
  const amount = Number(match[1]).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
  return match[2] ? `${amount} ${match[2]}` : amount;
}

/**
 * The end of a row's id, to tell rows apart. Not its start: that is the time the row was made, so
 * the rows of one upload share it.
 */
export function shortId(id: string): string {
  return id.slice(-8);
}
