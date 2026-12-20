import type { TimelessDateString } from '../../../shared/types/index.js';

/**
 * Reads the service or billing period a document's description or remarks state, as dates. Only
 * text already stored is read: nothing here runs OCR.
 *
 * A month or a day with no year takes the year that puts it on or before the document date (a bill
 * dated in January for "December" is for the December before it). The end of a range with no year
 * takes the first year that puts it on or after its start ("Dec 18 - Jan 17").
 */

export interface ServicePeriod {
  start: TimelessDateString;
  end: TimelessDateString;
  /** the phrase the period was read from, as written */
  text: string;
}

const ENGLISH_MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const HEBREW_MONTHS: Record<string, number> = {
  ינואר: 1,
  פברואר: 2,
  מרץ: 3,
  מרס: 3,
  אפריל: 4,
  מאי: 5,
  יוני: 6,
  יולי: 7,
  אוגוסט: 8,
  ספטמבר: 9,
  אוקטובר: 10,
  נובמבר: 11,
  דצמבר: 12,
};

const EN_MONTH = String.raw`\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?`;
const HE_MONTH = `(?:${Object.keys(HEBREW_MONTHS).join('|')})`;
const MONTH = `(?:${EN_MONTH}|${HE_MONTH})`;
const SEP = String.raw`\s*(?:-|–|—|to|until|through|till|עד)\s*`;
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?\b`;
const YEAR = String.raw`(\d{4})`;

function monthNumber(name: string | undefined): number | null {
  if (!name) return null;
  const clean = name.replace('.', '').trim();
  if (HEBREW_MONTHS[clean]) return HEBREW_MONTHS[clean];
  return ENGLISH_MONTHS[clean.slice(0, 3).toLowerCase()] ?? null;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toDate(year: number, month: number, day: number): TimelessDateString | null {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return `${year}-${pad(month)}-${pad(day)}` as TimelessDateString;
}

function fullYear(raw: string): number {
  const value = Number(raw);
  return raw.length === 2 ? 2000 + value : value;
}

/** The year that puts the month on or before the document's month. */
function yearOnOrBefore(month: number, documentDate: TimelessDateString): number {
  const documentYear = Number(documentDate.slice(0, 4));
  const documentMonth = Number(documentDate.slice(5, 7));
  return month <= documentMonth ? documentYear : documentYear - 1;
}

function period(
  start: TimelessDateString | null,
  end: TimelessDateString | null,
  text: string,
): ServicePeriod | null {
  if (!start || !end || end < start) return null;
  // a stated period longer than three years is more likely a misread than a service period
  if (Number(end.slice(0, 4)) - Number(start.slice(0, 4)) > 3) return null;
  return { start, end, text: text.trim().replace(/\s+/g, ' ') };
}

/** Fills an end with no year: the first year on or after the start. */
function endAfter(start: TimelessDateString, month: number, day: number | 'last') {
  let year = Number(start.slice(0, 4));
  for (let attempt = 0; attempt < 2; attempt += 1, year += 1) {
    const date = toDate(year, month, day === 'last' ? daysInMonth(year, month) : day);
    if (date && date >= start) return date;
  }
  return null;
}

type Reader = (match: RegExpMatchArray, documentDate: TimelessDateString) => ServicePeriod | null;

const NUMERIC_DATE = String.raw`(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})|(\d{4})-(\d{2})-(\d{2})`;

function numericDate(groups: (string | undefined)[]): TimelessDateString | null {
  const [d, m, y, isoY, isoM, isoD] = groups;
  if (isoY) return toDate(Number(isoY), Number(isoM), Number(isoD));
  // day first, as Israeli and European documents write it
  return toDate(fullYear(y!), Number(m), Number(d));
}

const READERS: readonly { pattern: RegExp; read: Reader }[] = [
  {
    // 01/12/2025 - 31/12/2025, 2025-12-01 to 2025-12-31
    pattern: new RegExp(`(?:${NUMERIC_DATE})${SEP}(?:${NUMERIC_DATE})`, 'i'),
    read: match =>
      period(numericDate(match.slice(1, 7)), numericDate(match.slice(7, 13)), match[0]),
  },
  {
    // December 1 to December 31, Dec 18 - Jan 17, Dec 1, 2025 - Jan 31, 2026, December 1 - 31
    pattern: new RegExp(
      String.raw`(${MONTH})\s*${DAY},?\s*${YEAR}?${SEP}(${MONTH})?\s*${DAY},?\s*${YEAR}?`,
      'i',
    ),
    read: (match, documentDate) => {
      const [, m1, d1, y1, m2, d2, y2] = match;
      const startMonth = monthNumber(m1)!;
      const endMonth = monthNumber(m2) ?? startMonth;
      const start = toDate(
        y1 ? Number(y1) : yearOnOrBefore(startMonth, documentDate),
        startMonth,
        Number(d1),
      );
      if (!start) return null;
      const end = y2
        ? toDate(Number(y2), endMonth, Number(d2))
        : endAfter(start, endMonth, Number(d2));
      return period(start, end, match[0]);
    },
  },
  {
    // 1 December - 31 December 2025, 18 Dec - 17 Jan
    pattern: new RegExp(
      String.raw`\b${DAY}\s+(${MONTH})\s*${YEAR}?${SEP}${DAY}\s+(${MONTH})\s*${YEAR}?`,
      'i',
    ),
    read: (match, documentDate) => {
      const [, d1, m1, y1, d2, m2, y2] = match;
      const startMonth = monthNumber(m1)!;
      const endMonth = monthNumber(m2)!;
      const start = toDate(
        y1 ? Number(y1) : yearOnOrBefore(startMonth, documentDate),
        startMonth,
        Number(d1),
      );
      if (!start) return null;
      const end = y2
        ? toDate(Number(y2), endMonth, Number(d2))
        : endAfter(start, endMonth, Number(d2));
      return period(start, end, match[0]);
    },
  },
  {
    // Sep 2025 - Aug 2026, September - August, 09/2025 - 08/2026
    pattern: new RegExp(
      String.raw`(?:(${MONTH})\s*${YEAR}?|(?<![\d/.])(\d{1,2})[./](\d{4}))${SEP}(?:(${MONTH})\s*${YEAR}?|(\d{1,2})[./](\d{4}))(?![\d/.])`,
      'i',
    ),
    read: (match, documentDate) => {
      const [, mn1, y1, mm1, yy1, mn2, y2, mm2, yy2] = match;
      const startMonth = monthNumber(mn1) ?? Number(mm1);
      const endMonth = monthNumber(mn2) ?? Number(mm2);
      const startYear = y1 || yy1 ? Number(y1 || yy1) : yearOnOrBefore(startMonth, documentDate);
      const start = toDate(startYear, startMonth, 1);
      if (!start) return null;
      const endYear = y2 || yy2;
      const end = endYear
        ? toDate(Number(endYear), endMonth, daysInMonth(Number(endYear), endMonth))
        : endAfter(start, endMonth, 'last');
      return period(start, end, match[0]);
    },
  },
  {
    // a single month: December 2025, for December, period 12/2025, חודש דצמבר
    pattern: new RegExp(
      String.raw`(?:(?:for|period|month of|חודש|לחודש)\s*:?\s*(?:the\s+month\s+of\s+)?(${MONTH})\s*${YEAR}?|(${MONTH})\s+${YEAR}|(?<![\d/.])(\d{1,2})[./](\d{4})(?![\d/.]))`,
      'i',
    ),
    read: (match, documentDate) => {
      const [, ctxMonth, ctxYear, bareMonth, bareYear, mm, yyyy] = match;
      const month = monthNumber(ctxMonth ?? bareMonth) ?? Number(mm);
      const rawYear = ctxYear ?? bareYear ?? yyyy;
      const year = rawYear ? Number(rawYear) : yearOnOrBefore(month, documentDate);
      return period(
        toDate(year, month, 1),
        toDate(year, month, daysInMonth(year, month)),
        match[0],
      );
    },
  },
];

/**
 * The first service or billing period stated in any of the texts, as dates; null when none is.
 * `documentDate` supplies the year where the text gives none.
 */
export function parseServicePeriod(
  documentDate: TimelessDateString,
  ...texts: readonly (string | null | undefined)[]
): ServicePeriod | null {
  for (const text of texts) {
    if (!text) continue;
    for (const { pattern, read } of READERS) {
      const match = text.match(pattern);
      if (match) {
        const found = read(match, documentDate);
        if (found) return found;
      }
    }
  }
  return null;
}

/** Days from `start` to `end`, both included. */
export function daysBetween(start: TimelessDateString, end: TimelessDateString): number {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
}

/** How many days of the period fall in `year`: 0 when none does. */
export function daysInYear(servicePeriod: Pick<ServicePeriod, 'start' | 'end'>, year: number) {
  const yearStart = `${year}-01-01` as TimelessDateString;
  const yearEnd = `${year}-12-31` as TimelessDateString;
  const start = servicePeriod.start > yearStart ? servicePeriod.start : yearStart;
  const end = servicePeriod.end < yearEnd ? servicePeriod.end : yearEnd;
  return end < start ? 0 : daysBetween(start, end);
}
