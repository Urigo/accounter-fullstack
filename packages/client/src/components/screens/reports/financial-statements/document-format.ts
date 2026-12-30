import { textDirection } from '../../../../helpers/text-direction.js';
import { DOCUMENT_CAPTIONS } from './document-captions.js';

/**
 * How the financial statements document is laid out, apart from React: the column headings, the
 * dates in words, the look of a row by its kind, and the order of the checks. The amounts arrive
 * printed (`text`), so nothing here formats a number.
 */

export type StatementRowKind = 'HEADING' | 'ITEM' | 'SUBTOTAL' | 'TOTAL' | 'NOTE_ROW';
export type CheckStatus = 'PASS' | 'FAIL' | 'INFO';

/**
 * Which headings a table of amounts gets: the balance sheet's dates, the profit and loss's years
 * under "for the year ended", or the bare years of a note's breakdown and the retained earnings
 * movement.
 */
export type TableLayout = 'balanceSheet' | 'profitAndLoss' | 'plain';

/** A `yyyy-mm-dd` date in Hebrew words ("15 במרץ 2026"); null for no date or one that is not a day. */
export function hebrewLongDate(date: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? '');
  if (!match) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const monthName = DOCUMENT_CAPTIONS.months[month - 1];
  if (!monthName || day < 1 || day > 31) {
    return null;
  }
  return `${day} ב${monthName} ${year}`;
}

/** "31 בדצמבר 2025" */
export function yearEndCaption(year: number): string {
  return `${DOCUMENT_CAPTIONS.yearEnd} ${year}`;
}

/** "ליום 31 בדצמבר 2025", under a title */
export function asOfYearEnd(year: number): string {
  return `${DOCUMENT_CAPTIONS.asOf} ${yearEndCaption(year)}`;
}

export type ColumnHeadings = {
  /** the line over all the year columns; null when the table has none */
  over: string | null;
  /** one heading per year column: the year of the statements, then the prior year when it prints */
  columns: string[];
};

export function columnHeadings(
  layout: TableLayout,
  year: number,
  hasComparatives: boolean,
): ColumnHeadings {
  const years = hasComparatives ? [year, year - 1] : [year];
  switch (layout) {
    case 'balanceSheet':
      return { over: null, columns: years.map(yearEndCaption) };
    case 'profitAndLoss':
      return { over: DOCUMENT_CAPTIONS.yearEnded, columns: years.map(String) };
    case 'plain':
      return { over: null, columns: years.map(String) };
  }
}

export type RowClasses = { row: string; label: string; figure: string };

const PLAIN_ROW: RowClasses = { row: '', label: '', figure: '' };

/**
 * The classes of a row by its kind: a heading is bold, a subtotal has one rule over its figures,
 * a total is bold over a double rule. `figure` goes on the box around each amount.
 */
export function rowClasses(kind: string): RowClasses {
  switch (kind as StatementRowKind) {
    case 'HEADING':
      return { row: 'font-bold', label: 'pt-3 underline underline-offset-2', figure: '' };
    case 'SUBTOTAL':
      return { row: '', label: '', figure: 'border-t border-gray-900' };
    case 'TOTAL':
      return {
        row: 'font-bold',
        label: '',
        figure: 'border-t border-b-4 border-double border-gray-900',
      };
    default:
      return PLAIN_ROW;
  }
}

/** The text of an amount's cell: blank when the row has no amount (a statement with no template) */
export function figureText(figure: { readonly text: string } | null | undefined): string {
  return figure?.text ?? '';
}

/** What comes before a note's title, as in "ביאור 3 - כללי" */
export function noteHeading(noteCaption: string, number: number): string {
  return `${noteCaption} ${number} - `;
}

/**
 * A company's name for the running header, whose line is right to left: one all in English keeps
 * its own direction inside it, as `<bdi>` does in the page.
 */
export function runningHeaderText(name: string): string {
  return textDirection(name, 'rtl') === 'ltr' ? `\u2066${name}\u2069` : name;
}

export type TextRun = { text: string; bold: boolean };

/**
 * A line or a paragraph of a note's text as runs: what is written between two pairs of asterisks
 * (`**1. Heading**`) is bold, the rest is plain. The marks must close on the line they open on,
 * around text that does not start or end with a space; anything else stays as it was written.
 */
export function boldRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  const push = (part: string, bold: boolean) => {
    if (part !== '') {
      runs.push({ text: part, bold });
    }
  };
  const marked = /\*\*(?!\s)([^\n]*?[^\s*]|[^\s*])\*\*/g;
  let last = 0;
  for (const match of text.matchAll(marked)) {
    push(text.slice(last, match.index), false);
    push(match[1]!, true);
    last = match.index + match[0].length;
  }
  push(text.slice(last), false);
  return runs;
}

/** The left-to-right mark: invisible, and a Latin letter to the bidirectional algorithm */
const LRM = '\u200E';

/**
 * The full stop of a Latin abbreviation in a right-to-left line ("Example Ltd. בסך"): alone it
 * belongs to neither side, so the browser draws it before the name (".Example Ltd"). A
 * left-to-right mark after it keeps it where it was written. A full stop that ends a sentence
 * after any other Latin word is left to the line's direction, as it should be.
 */
export function keepAbbreviationStops(text: string): string {
  return text.replace(/\b(Ltd|Inc|Corp|Co|LLC|LLP|PLC|GmbH|Pty)\.(?!\u200E)/g, `$1.${LRM}`);
}

/**
 * Whether the whole text is bold: a sub-heading. A colon after the bold (`**Heading**:`) is still
 * a part of it.
 */
export function isBoldLine(text: string): boolean {
  const runs = boldRuns(text.trim().replace(/\s*:$/, ''));
  return runs.length === 1 && runs[0]!.bold;
}

/**
 * Whether a paragraph leads into what is under it, and so is not left at the foot of a printed
 * page without it: a sub-heading, or a line that ends with a colon.
 */
export function leadsIntoNext(text: string): boolean {
  return isBoldLine(text) || text.trim().endsWith(':');
}

/**
 * A text as a CSS string, for the `content` of a printed page's margin: everything but letters,
 * digits and spaces is written as an escape, so no text can end the string or the rule.
 */
export function cssString(text: string): string {
  let escaped = '';
  for (const character of text) {
    escaped += /[\p{L}\p{N} ]/u.test(character)
      ? character
      : `\\${character.codePointAt(0)!.toString(16)} `;
  }
  return `"${escaped}"`;
}

/** A table of amounts with at most this many rows is never split between two printed pages */
export const WHOLE_TABLE_ROWS = 12;

/**
 * How a row of a printed table behaves at a page break. No row is split; the first row stays with
 * the headings and the row after it, and the last row with the one before it, so a table never
 * breaks right after its first row or leaves its last row alone. A caption row stays with the row
 * under it, and a sum with the row above it.
 */
export function rowBreakClasses(index: number, count: number, kind?: string): string {
  const classes = ['break-inside-avoid'];
  if (index === 0 || (kind as StatementRowKind) === 'HEADING') {
    classes.push('break-after-avoid');
  }
  if (
    (index === count - 1 && count > 1) ||
    (kind as StatementRowKind) === 'SUBTOTAL' ||
    (kind as StatementRowKind) === 'TOTAL'
  ) {
    classes.push('break-before-avoid');
  }
  return classes.join(' ');
}

/** The footnotes the rows refer to, in the document's order, each once */
export function referencedFootnotes<T extends { readonly marker: string }>(
  rows: readonly { readonly footnote: string | null | undefined }[],
  footnotes: readonly T[],
): T[] {
  const markers = new Set(rows.map(row => row.footnote).filter(Boolean));
  return footnotes.filter(footnote => markers.has(footnote.marker));
}

const CHECK_ORDER: Record<CheckStatus, number> = { FAIL: 0, INFO: 1, PASS: 2 };

/** The checks with what failed first, then what is for information; otherwise in their order */
export function sortChecks<T extends { readonly status: string }>(checks: readonly T[]): T[] {
  const rank = (check: T) => CHECK_ORDER[check.status as CheckStatus] ?? CHECK_ORDER.INFO;
  return checks
    .map((check, index) => ({ check, index }))
    .sort((a, b) => rank(a.check) - rank(b.check) || a.index - b.index)
    .map(({ check }) => check);
}

export function countFailedChecks(
  checks: readonly { readonly status: string }[] | null | undefined,
): number {
  return (checks ?? []).filter(check => check.status === 'FAIL').length;
}

/** The default name of the PDF: the browser names a printed page after its title */
export function statementsFileName(year: number): string {
  return `financial-statements-${year}`;
}

/**
 * Whether a cell of a typed table is a figure: digits with the signs, separators, brackets and
 * currency marks that go with them ("-500", "(1,200)", "6%-7%", "01/01/2025-31/12/2025"), and no
 * letters. In a right-to-left cell such a text is reordered around its signs ("-500" shows as
 * "500-"), so the page sets it left to right, as the figures of the statements are.
 */
export function isFigureCell(text: string): boolean {
  return /\d/.test(text) && /^[\d\s.,:/%()+\u2212\u20aa$\u20ac-]+$/.test(text);
}

/** The timezone the server takes a calendar day in (`TENANT_TIMEZONE` there) */
const STATEMENTS_TIMEZONE = 'Asia/Jerusalem';

/**
 * The period end (yyyy-mm-dd) when it is today or later, as the server sees today; null once the
 * day has passed. The statements of such a year are as of a day that has not come, and finalizing
 * them needs a reason.
 */
export function notEndedUntil(
  periodEnd: string | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!periodEnd) {
    return null;
  }
  // en-CA writes a date as yyyy-mm-dd
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: STATEMENTS_TIMEZONE }).format(now);
  return today <= periodEnd ? periodEnd : null;
}
