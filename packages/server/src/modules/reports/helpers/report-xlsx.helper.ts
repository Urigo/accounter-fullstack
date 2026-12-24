import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import type { TimelessDateString } from '../../../shared/types/index.js';

/*
 * Reports as Excel workbooks for the people who work on them outside the app (the accountant, the
 * tax consultant): plain tables, one per sheet, with a heading row that stays on screen, so they
 * can be sorted, filtered and summed as they are.
 *
 * Every cell holds a plain value, totals included, with no formulas: `write-excel-file` cannot
 * write a formula's cached result, so a viewer that does not recalculate would show it empty.
 * Text is always written as text, so an account name or a description that starts with "=" is
 * never run as a formula.
 */

export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The most characters Excel accepts in a cell; a file with a longer one opens as damaged */
const MAX_CELL_TEXT_LENGTH = 32_767;
/** The most characters Excel accepts in the name of a sheet */
const MAX_SHEET_NAME_LENGTH = 31;

/**
 * - `text`: written as text, codes and IDs included
 * - `integer`: a whole number with no thousands separators, such as a sort code
 * - `number`: a number as it is, such as a count of months or a part of a position
 * - `amount`: rounded to two decimals
 * - `percent`: a fraction (0.23 shows as 23.0%)
 * - `date`: a `yyyy-mm-dd` date
 */
export type XlsxCellKind = 'text' | 'integer' | 'number' | 'amount' | 'percent' | 'date';

export type XlsxColumn<Row> = {
  heading: string;
  /** In characters */
  width: number;
  /** What the column holds; a function when it differs between rows */
  kind: XlsxCellKind | ((row: Row) => XlsxCellKind);
  /** Null and undefined leave the cell empty */
  value: (row: Row) => string | number | null | undefined;
};

export type XlsxTable<Row> = {
  /** The sheet's name */
  name: string;
  columns: readonly XlsxColumn<Row>[];
  rows: readonly Row[];
  /** Rows to show in bold, such as totals */
  isBold?: (row: Row) => boolean;
};

/** What a cell holds, once it is in the form its kind is written in; null is an empty cell */
export type XlsxCell = string | number | null;

/** A sheet as plain data, which can be handed to the thread that writes it */
export type XlsxSheet = {
  name: string;
  columns: { heading: string; width: number }[];
  rows: { kinds: XlsxCellKind[]; cells: XlsxCell[]; isBold: boolean }[];
};

/** The date at UTC midnight, which `write-excel-file` stores as that calendar date's serial */
export function toExcelDate(date: TimelessDateString): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * The amount in whole agorot, so that adding many floating point amounts up does not show in the
 * cell. Never -0, which Excel shows as -0.00.
 */
export function roundAmount(amount: number): number {
  return Math.round(amount * 100) / 100 || 0;
}

function cellOf(kind: XlsxCellKind, value: string | number | null | undefined): XlsxCell {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  switch (kind) {
    case 'text':
      return String(value).slice(0, MAX_CELL_TEXT_LENGTH);
    case 'amount':
      return roundAmount(Number(value));
    default:
      return value;
  }
}

/** A sheet with one heading row and one row per table row */
export function xlsxSheet<Row>({ name, columns, rows, isBold }: XlsxTable<Row>): XlsxSheet {
  return {
    name: name.slice(0, MAX_SHEET_NAME_LENGTH),
    columns: columns.map(({ heading, width }) => ({ heading, width })),
    rows: rows.map(row => {
      const kinds = columns.map(({ kind }) => (typeof kind === 'function' ? kind(row) : kind));
      return {
        kinds,
        cells: columns.map(({ value }, index) => cellOf(kinds[index], value(row))),
        isBold: isBold?.(row) ?? false,
      };
    }),
  };
}

/** The worker beside this file: compiled in `dist`, and the source itself in the unit tests */
const WORKER_URL = new URL(
  `./report-xlsx.worker.${import.meta.url.endsWith('.ts') ? 'ts' : 'js'}`,
  import.meta.url,
);

/** Writes the sheets to an .xlsx file, on another thread (`report-xlsx.worker.ts` says why). */
export async function buildXlsx(sheets: XlsxSheet[]): Promise<Buffer> {
  // `execArgv`: without it the thread would load what the server preloads, such as its telemetry
  const worker = new Worker(WORKER_URL, { workerData: sheets, execArgv: [] });
  // rejects when the worker throws
  const [file] = (await once(worker, 'message')) as [Uint8Array<ArrayBuffer>];
  return Buffer.from(file.buffer, file.byteOffset, file.byteLength);
}

/** A file name from free text, such as a report's name: without the characters systems refuse */
export function xlsxFileName(...parts: (string | number)[]): string {
  const name = parts
    .join('_')
    // oxlint-disable-next-line no-control-regex -- control characters are not allowed in file names
    .replaceAll(/[\u0000-\u001F"*/:<>?\\|]/g, '-')
    .replaceAll(/\s+/g, '_');
  return `${name}.xlsx`;
}

/** The parent of a `ReportXlsxFile` */
export async function reportXlsxFile(id: string, fileName: string, sheets: XlsxSheet[]) {
  const file = await buildXlsx(sheets);
  return {
    id,
    fileName,
    mimeType: XLSX_MIME_TYPE,
    encodedContent: file.toString('base64'),
  };
}
