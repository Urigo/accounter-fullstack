import type { TimelessDateString } from '../../../shared/types/index.js';

/**
 * Reads the service or billing periods a document's description or remarks state, as dates. Only
 * text already stored is read: nothing here runs OCR.
 *
 * - Every range in the text is read, not only the first. A range labelled as the service (usage,
 *   work, subscription) period wins over one labelled as the billing (invoice, statement) period:
 *   the cut-off follows when the service was received.
 * - A month or a day with no year takes the year that puts it on or before the document date (a
 *   bill dated in January for "December" is for the December before it). The end of a range with no
 *   year takes the first year that puts it on or after its start ("Dec 18 - Jan 17").
 * - A numeric date such as 12/04/2030 is day first in Israel and Europe and month first in the US,
 *   and one vendor can issue both. The order is decided per range: a part above 12 settles it, and
 *   otherwise the reading that is plausible for the document (see `decideOrder`). When both readings
 *   stay plausible the range is returned as ambiguous, with both readings, and never prorated.
 */

export type ServicePeriodLabel = 'SERVICE' | 'BILLING' | 'OTHER';
export type NumericOrder = 'DAY_FIRST' | 'MONTH_FIRST';

export interface ServicePeriod {
  start: TimelessDateString;
  end: TimelessDateString;
  /** the phrase the period was read from, as written */
  text: string;
  label: ServicePeriodLabel;
  /** for a numeric range, the order its dates were read in; null otherwise */
  order: NumericOrder | null;
}

export interface AmbiguousPeriod {
  /** the phrase, as written */
  text: string;
  label: ServicePeriodLabel;
  /** the day-first and the month-first reading, both plausible */
  readings: ServicePeriod[];
}

export interface StatedPeriods {
  /** the periods read with certainty, service-labelled ones only when the text has any */
  periods: ServicePeriod[];
  /** the ranges whose date order could not be decided */
  ambiguous: AmbiguousPeriod[];
  /**
   * the phrases that look like a date range but read as none (an impossible date, an end before
   * its start, either way round): never dropped silently, so the bill can block on them
   */
  unreadable: string[];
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
const TIME = String.raw`(?:[ T]+(\d{1,2}:\d{2})(?::\d{2})?)?`;

const SERVICE_LABEL =
  /(?:service|usage|work|subscription|consumption|coverage|תקופת השירות|תקופת העבודה)[\s\w:]{0,12}$/i;
const BILLING_LABEL = /(?:billing|invoice|statement|cycle|תקופת החיוב)[\s\w:]{0,12}$/i;
const MONTHLY_WORDS = /billing|monthly|cycle|month|חודשי/i;

const DAY_MS = 86_400_000;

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

function addDays(date: TimelessDateString, days: number): TimelessDateString {
  return new Date(Date.parse(date) + days * DAY_MS)
    .toISOString()
    .slice(0, 10) as TimelessDateString;
}

function fullYear(raw: string): number {
  const value = Number(raw);
  return raw.length === 2 ? 2000 + value : value;
}

/** An end written at midnight ("01/01/2031 00:00") is the end of the day before. */
function isMidnight(time: string | undefined): boolean {
  return !!time && /^0?0:00$/.test(time);
}

/** The year that puts the month on or before the document's month. */
function yearOnOrBefore(month: number, documentDate: TimelessDateString): number {
  const documentYear = Number(documentDate.slice(0, 4));
  const documentMonth = Number(documentDate.slice(5, 7));
  return month <= documentMonth ? documentYear : documentYear - 1;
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

/** Days from `start` to `end`, both included. */
export function daysBetween(start: TimelessDateString, end: TimelessDateString): number {
  return Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1;
}

/** How many days of the period fall in `year`: 0 when none does. */
export function daysInYear(servicePeriod: Pick<ServicePeriod, 'start' | 'end'>, year: number) {
  const yearStart = `${year}-01-01` as TimelessDateString;
  const yearEnd = `${year}-12-31` as TimelessDateString;
  const start = servicePeriod.start > yearStart ? servicePeriod.start : yearStart;
  const end = servicePeriod.end < yearEnd ? servicePeriod.end : yearEnd;
  return end < start ? 0 : daysBetween(start, end);
}

type Span = { start: TimelessDateString; end: TimelessDateString };

/** A range of dates, or null when it is not one: the end before the start, or over three years. */
function range(start: TimelessDateString | null, end: TimelessDateString | null): Span | null {
  if (!start || !end || end < start) return null;
  if (daysBetween(start, end) > 3 * 366) return null;
  return { start, end };
}

// ─── Numeric ranges: deciding the order of day and month ──────────────────

export interface NumericDate {
  first: number;
  second: number;
  year: number;
  separator: string;
  time?: string;
}

function readNumeric(
  first: string,
  separator: string,
  second: string,
  year: string,
  time: string | undefined,
): NumericDate {
  return { first: Number(first), second: Number(second), year: fullYear(year), separator, time };
}

function numericToDate(date: NumericDate, order: NumericOrder): TimelessDateString | null {
  return order === 'DAY_FIRST'
    ? toDate(date.year, date.second, date.first)
    : toDate(date.year, date.first, date.second);
}

/** Runs from a day of a month to the same day, or the day before it, of a later month. */
function isWholeMonths(start: TimelessDateString, end: TimelessDateString): boolean {
  const startDay = Number(start.slice(8, 10));
  const endDay = Number(end.slice(8, 10));
  const dayAfterEnd = Number(addDays(end, 1).slice(8, 10));
  return dayAfterEnd === startDay || endDay === startDay;
}

/** A billing period starts or ends within about six weeks of its document. */
function isNearDocument(candidate: Span, documentDate: TimelessDateString): boolean {
  const distance = (date: TimelessDateString) =>
    Math.abs(Date.parse(date) - Date.parse(documentDate)) / DAY_MS;
  return Math.min(distance(candidate.start), distance(candidate.end)) <= 45;
}

type Reading = Span & { order: NumericOrder };

/**
 * The plausible readings of a numeric range. A dot is day first (no US document writes one) and a
 * part above 12 settles the order. Otherwise each test below is applied in turn, and the first that
 * leaves one reading decides: near the document date; about a month long when the text says
 * billing or monthly; whole months. Two readings back mean the range is ambiguous.
 */
export function decideOrder(
  from: NumericDate,
  to: NumericDate,
  documentDate: TimelessDateString,
  context = '',
): Reading[] {
  const orders: NumericOrder[] = [];
  const dayFirstOnly = from.separator === '.' || from.first > 12 || to.first > 12;
  const monthFirstOnly = from.second > 12 || to.second > 12;
  if (!monthFirstOnly) orders.push('DAY_FIRST');
  if (!dayFirstOnly) orders.push('MONTH_FIRST');

  const candidates: Reading[] = orders.flatMap(order => {
    let end = numericToDate(to, order);
    if (end && isMidnight(to.time)) end = addDays(end, -1);
    const found = range(numericToDate(from, order), end);
    return found ? [{ order, ...found }] : [];
  });
  return chooseReadings(candidates, documentDate, context);
}

/**
 * Keeps the plausible readings of a numeric range: at most about a year long, then the first test
 * that leaves one reading decides (near the document date; about a month long when the text says
 * billing or monthly; whole months). Two readings back mean the range is ambiguous.
 */
function chooseReadings(
  all: readonly Reading[],
  documentDate: TimelessDateString,
  context: string,
): Reading[] {
  let candidates = all.filter(c => daysBetween(c.start, c.end) <= 400);
  // the same digits both ways (01/01/2031 - 01/01/2031) read the same
  if (
    candidates.length === 2 &&
    candidates[0].start === candidates[1].start &&
    candidates[0].end === candidates[1].end
  ) {
    return [candidates[0]];
  }
  if (candidates.length < 2) return candidates;

  const tests: ((candidate: Reading) => boolean)[] = [
    candidate => isNearDocument(candidate, documentDate),
    candidate => {
      if (!MONTHLY_WORDS.test(context)) return true;
      const days = daysBetween(candidate.start, candidate.end);
      return days >= 27 && days <= 32;
    },
    candidate => isWholeMonths(candidate.start, candidate.end),
  ];
  for (const test of tests) {
    const kept = candidates.filter(test);
    if (kept.length === 1) return kept;
    if (kept.length > 1) candidates = kept;
  }
  return candidates;
}

/** The readings of a numeric range written without years ("12/27 - 01/26"). */
function yearlessReadings(
  [a1, s1, b1, a2, b2]: string[],
  documentDate: TimelessDateString,
  context: string,
): Reading[] {
  const orders: NumericOrder[] = [];
  const [p1, q1, p2, q2] = [a1, b1, a2, b2].map(Number);
  const dayFirstOnly = s1 === '.' || p1 > 12 || p2 > 12;
  const monthFirstOnly = q1 > 12 || q2 > 12;
  if (!monthFirstOnly) orders.push('DAY_FIRST');
  if (!dayFirstOnly) orders.push('MONTH_FIRST');
  const candidates = orders.flatMap(order => {
    const [m1, d1, m2, d2] = order === 'DAY_FIRST' ? [q1, p1, q2, p2] : [p1, q1, p2, q2];
    const start = toDate(yearOnOrBefore(m1, documentDate), m1, d1);
    const found = start ? range(start, endAfter(start, m2, d2)) : null;
    return found ? [{ order, ...found }] : [];
  });
  return chooseReadings(candidates, documentDate, context);
}

// ─── Readers ────────────────────────────────────────────────────────────

type Found =
  | ({ kind: 'period'; order: NumericOrder | null } & Span)
  | { kind: 'ambiguous'; readings: Reading[] };

type Reader = (
  match: RegExpExecArray,
  documentDate: TimelessDateString,
  context: string,
) => Found | null;

const asPeriod = (found: Span | null, order: NumericOrder | null = null): Found | null =>
  found ? { kind: 'period', ...found, order } : null;

const NUMERIC = String.raw`(?<![\d/]|\d[./-])(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})${TIME}(?![\d/]|[./-]\d)`;
const ISO = String.raw`(\d{4})-(\d{2})-(\d{2})${TIME}`;

/** `range`: the reader reads a range of dates, so a match it cannot read is reported as unreadable. */
const READERS: readonly { pattern: RegExp; read: Reader; range: boolean }[] = [
  {
    range: true,
    // 2030-12-01 to 2030-12-31
    pattern: new RegExp(`${ISO}${SEP}${ISO}`, 'gi'),
    read: match => {
      const [, y1, m1, d1, , y2, m2, d2, t2] = match;
      let end = toDate(Number(y2), Number(m2), Number(d2));
      if (end && isMidnight(t2)) end = addDays(end, -1);
      return asPeriod(range(toDate(Number(y1), Number(m1), Number(d1)), end));
    },
  },
  {
    range: true,
    // 01/12/2030 - 31/12/2030, 12/04/2030 - 01/03/2031, 1/1/2031 to 1/31/2031, with times
    pattern: new RegExp(`${NUMERIC}${SEP}${NUMERIC}`, 'gi'),
    read: (match, documentDate, context) => {
      const [, a1, s1, b1, y1, t1, a2, s2, b2, y2, t2] = match;
      const readings = decideOrder(
        readNumeric(a1, s1, b1, y1, t1),
        readNumeric(a2, s2, b2, y2, t2),
        documentDate,
        context,
      );
      if (!readings.length) return null;
      if (readings.length === 1) return { kind: 'period', ...readings[0] };
      return { kind: 'ambiguous', readings };
    },
  },
  {
    range: true,
    // 12/27 - 01/26, written without years
    pattern: new RegExp(
      String.raw`(?<![\d/]|\d[./-])(\d{1,2})([./])(\d{1,2})(?![\d/]|[./-]\d)${SEP}(?<![\d/]|\d[./-])(\d{1,2})\2(\d{1,2})(?![\d/]|[./-]\d)`,
      'gi',
    ),
    read: (match, documentDate, context) => {
      const [, a1, s1, b1, a2, b2] = match;
      const readings = yearlessReadings([a1, s1, b1, a2, b2], documentDate, context);
      if (!readings.length) return null;
      if (readings.length === 1) return { kind: 'period', ...readings[0] };
      return { kind: 'ambiguous', readings };
    },
  },
  {
    range: true,
    // December 1 to December 31, Dec 18 - Jan 17, Dec 6, 2030 – Jan 5, 2031, December 1 - 31
    pattern: new RegExp(
      String.raw`(${MONTH})\s*${DAY},?\s*${YEAR}?${SEP}(${MONTH})?\s*${DAY},?\s*${YEAR}?`,
      'gi',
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
      return asPeriod(range(start, end));
    },
  },
  {
    range: true,
    // 1 December - 31 December 2030, 25 Dec 2030 to 24 Jan 2031
    pattern: new RegExp(
      String.raw`\b${DAY}\s+(${MONTH})\s*${YEAR}?${SEP}${DAY}\s+(${MONTH})\s*${YEAR}?`,
      'gi',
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
      return asPeriod(range(start, end));
    },
  },
  {
    range: true,
    // Sep 2030 - Aug 2031, September - August, 09/2030 - 08/2031
    pattern: new RegExp(
      String.raw`(?:(${MONTH})\s*${YEAR}?|(?<![\d/]|\d[./-])(\d{1,2})[./](\d{4}))${SEP}(?:(${MONTH})\s*${YEAR}?|(\d{1,2})[./](\d{4}))(?![\d/]|[./-]\d)`,
      'gi',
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
      return asPeriod(range(start, end));
    },
  },
  {
    range: false,
    // a whole year: for Tax Year 2030, fiscal year 2030, שנת המס 2030
    pattern: /(?:\b(?:tax|fiscal|financial)\s+year\s*:?\s*|שנת\s+(?:ה)?מס\s*)(\d{4})/gi,
    read: match => {
      const year = Number(match[1]);
      return asPeriod(range(toDate(year, 1, 1), toDate(year, 12, 31)));
    },
  },
  {
    range: false,
    // a single month: December 2030, for December, period 12/2030, חודש דצמבר
    pattern: new RegExp(
      String.raw`(?:(?:for|period|month of|חודש|לחודש)\s*:?\s*(?:the\s+month\s+of\s+)?(${MONTH})\s*${YEAR}?|(${MONTH})\s+${YEAR}|(?<![\d/]|\d[./-])(\d{1,2})[./](\d{4})(?![\d/]|[./-]\d))`,
      'gi',
    ),
    read: (match, documentDate) => {
      const [, ctxMonth, ctxYear, bareMonth, bareYear, mm, yyyy] = match;
      const month = monthNumber(ctxMonth ?? bareMonth) ?? Number(mm);
      const rawYear = ctxYear ?? bareYear ?? yyyy;
      const year = rawYear ? Number(rawYear) : yearOnOrBefore(month, documentDate);
      return asPeriod(range(toDate(year, month, 1), toDate(year, month, daysInMonth(year, month))));
    },
  },
];

function labelBefore(text: string, index: number): ServicePeriodLabel {
  const before = text.slice(Math.max(0, index - 40), index);
  if (SERVICE_LABEL.test(before)) return 'SERVICE';
  if (BILLING_LABEL.test(before)) return 'BILLING';
  return 'OTHER';
}

type Item = { index: number } & (
  { ambiguous: false; entry: ServicePeriod } | { ambiguous: true; entry: AmbiguousPeriod }
);

/**
 * Every period the texts state, read as dates. `documentDate` supplies the year where a text gives
 * none, and helps decide the order of a numeric range.
 */
export function readServicePeriods(
  documentDate: TimelessDateString,
  ...texts: readonly (string | null | undefined)[]
): StatedPeriods {
  const items: Item[] = [];
  const unreadable: string[] = [];
  let offset = 0;
  for (const text of texts) {
    if (!text) continue;
    // the spans already read: a later, looser reader must not read inside them again
    const taken: [number, number][] = [];
    const failed: { from: number; to: number; phrase: string }[] = [];
    for (const { pattern, read, range: isRange } of READERS) {
      pattern.lastIndex = 0;
      for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
        const from = match.index;
        const to = from + match[0].length;
        if (taken.some(([a, b]) => from < b && to > a)) continue;
        const result = read(match, documentDate, text.slice(Math.max(0, from - 40), to));
        if (!result) {
          if (isRange) failed.push({ from, to, phrase: match[0].trim().replace(/\s+/g, ' ') });
          continue;
        }
        taken.push([from, to]);
        const phrase = match[0].trim().replace(/\s+/g, ' ');
        const label = labelBefore(text, from);
        if (result.kind === 'period') {
          const { start, end, order } = result;
          items.push({
            index: offset + from,
            ambiguous: false,
            entry: { start, end, text: phrase, label, order },
          });
        } else {
          items.push({
            index: offset + from,
            ambiguous: true,
            entry: {
              text: phrase,
              label,
              readings: result.readings.map(({ start, end, order }) => ({
                start,
                end,
                text: phrase,
                label,
                order,
              })),
            },
          });
        }
      }
    }
    for (const miss of failed) {
      if (!taken.some(([a, b]) => miss.from < b && miss.to > a)) unreadable.push(miss.phrase);
    }
    offset += text.length + 1;
  }
  items.sort((a, b) => a.index - b.index);

  // the service period wins over the billing period
  const hasService = items.some(item => item.entry.label === 'SERVICE');
  const kept = items.filter(item => !hasService || item.entry.label === 'SERVICE');

  const unique = new Map<string, ServicePeriod>();
  const ambiguous: AmbiguousPeriod[] = [];
  for (const item of kept) {
    if (item.ambiguous) ambiguous.push(item.entry);
    else if (!unique.has(`${item.entry.start}:${item.entry.end}`)) {
      unique.set(`${item.entry.start}:${item.entry.end}`, item.entry);
    }
  }
  return { periods: [...unique.values()], ambiguous, unreadable: [...new Set(unreadable)] };
}

/**
 * The single period the texts state, as dates: null when they state none, several, or one whose
 * date order is ambiguous.
 */
export function parseServicePeriod(
  documentDate: TimelessDateString,
  ...texts: readonly (string | null | undefined)[]
): ServicePeriod | null {
  const { periods, ambiguous, unreadable } = readServicePeriods(documentDate, ...texts);
  return periods.length === 1 && !ambiguous.length && !unreadable.length ? periods[0] : null;
}
