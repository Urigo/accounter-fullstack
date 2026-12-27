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

/** "ביאור 3 - כללי" */
export function noteHeading(noteCaption: string, number: number, title: string): string {
  return `${noteCaption} ${number} - ${title}`;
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
