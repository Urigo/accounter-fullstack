import { parentPort, workerData } from 'node:worker_threads';
import writeXlsxFile, { type CellObject, type Row as SheetRow } from 'write-excel-file/node';
import type { XlsxCell, XlsxCellKind, XlsxSheet } from './report-xlsx.helper.js';

/*
 * Writes a workbook on a thread of its own; `buildXlsx` starts it. `write-excel-file` works without
 * a pause, which for a yearly ledger of tens of thousands of rows is seconds, and on the main
 * thread every other request would wait for it.
 *
 * Node runs this file as it is, also as TypeScript in the unit tests, so it imports no value from
 * another source file (only types) and uses only syntax that Node can strip.
 */

const FONT_FAMILY = 'Calibri';
const FONT_SIZE = 11;
const HEADING_BACKGROUND = '#E7E6E6';

/** Thousands separators and two decimals; zero shows as 0.00, unlike an empty cell */
const AMOUNT_FORMAT = '#,##0.00';
const PERCENT_FORMAT = '0.0%';
const DATE_FORMAT = 'dd/mm/yyyy';

function cellOf(kind: XlsxCellKind, value: XlsxCell): CellObject | null {
  if (value === null) {
    return null;
  }
  switch (kind) {
    case 'text':
      return { value: String(value), type: String };
    case 'integer':
      return { value: Number(value), type: Number, format: '0' };
    case 'number':
      return { value: Number(value), type: Number };
    case 'amount':
      return { value: Number(value), type: Number, format: AMOUNT_FORMAT };
    case 'percent':
      return { value: Number(value), type: Number, format: PERCENT_FORMAT };
    case 'date':
      // a date with no time is UTC midnight, which is stored as that calendar date
      return { value: new Date(value), type: Date, format: DATE_FORMAT };
  }
}

function toSheet({ name, columns, rows }: XlsxSheet) {
  const headings: SheetRow = columns.map(({ heading }) => ({
    value: heading,
    type: String,
    fontWeight: 'bold',
    backgroundColor: HEADING_BACKGROUND,
    wrap: true,
    alignVertical: 'center',
  }));
  return {
    sheet: name,
    data: [
      headings,
      ...rows.map(({ kinds, cells, isBold }): SheetRow =>
        cells.map((value, index) => {
          const cell = cellOf(kinds[index], value);
          return cell && isBold ? { ...cell, fontWeight: 'bold' } : cell;
        }),
      ),
    ],
    columns: columns.map(({ width }) => ({ width })),
    // the heading row stays on screen
    stickyRowsCount: 1,
  };
}

const file = await writeXlsxFile((workerData as XlsxSheet[]).map(toSheet), {
  fontFamily: FONT_FAMILY,
  fontSize: FONT_SIZE,
}).toBuffer();
parentPort?.postMessage(file);
