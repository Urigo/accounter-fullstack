import writeXlsxFile, { type Cell, type CellObject, type Row } from 'write-excel-file/node';
import { findElement, prependMarkupInsideElement } from 'write-excel-file/utility';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { Form1342, Form1342Note, Form1342Row } from './depreciation-form-1342.helper.js';

/*
 * Form 1342 as an Excel workbook: one right-to-left, landscape sheet laid out like the accountant's
 * working paper (the `טמפלט` sheet), without its two helper columns (A and B, used there for a
 * VLOOKUP). It renders the `buildForm1342` model only: every text and every amount comes from the
 * model, so the workbook agrees with the print view.
 *
 * Sheet columns:
 * - A, B, C: form column 1 (description, purchase date, activation date)
 * - D to M: form columns 2 to 11
 *
 * Every cell holds a plain value, total rows included. `write-excel-file` writes a formula without
 * a cached result, so a viewer that does not recalculate on open (LibreOffice by default, file
 * previewers) would show a SUM total as blank or 0.
 */

export const FORM_1342_XLSX_SHEET_NAME = 'טופס 1342';

export const FORM_1342_XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The template's widths of its columns C to O, in characters */
const COLUMN_WIDTHS = [
  24, 13.38, 12.75, 13.38, 12.75, 13.88, 8.88, 9.25, 9.25, 10.38, 11, 13.13, 12.75,
] as const;
const COLUMN_COUNT = COLUMN_WIDTHS.length;
const TOTAL_WIDTH = COLUMN_WIDTHS.reduce((sum, width) => sum + width, 0);

/** The template's fonts */
const FONT_FAMILY = 'Calibri';
const FONT_SIZE = 12;
const TITLE_FONT_SIZE = 14;
const SUBTITLE_FONT_SIZE = 10;
const COLUMN_NUMBER_FONT_SIZE = 9;
const FOOTER_FONT_SIZE = 9;

const AMOUNT_FORMAT = '#,##0';
const WHOLE_PERCENT_FORMAT = '0%';
const PERCENT_FORMAT = '0.0%';
const DATE_FORMAT = 'dd/mm/yyyy';

const BORDER: CellObject = { borderStyle: 'thin' };
const TABLE_CELL: CellObject = { ...BORDER, alignVertical: 'center' };
const HEADING_CELL: CellObject = {
  ...TABLE_CELL,
  fontWeight: 'bold',
  align: 'center',
  wrap: true,
};

/* ------------------------------------------ columns ------------------------------------------ */

/** The 0-based sheet columns a form column (1 to 11) spans: column 1 spans A to C */
function sheetColumns(formColumn: number): { first: number; last: number } {
  return formColumn === 1 ? { first: 0, last: 2 } : { first: formColumn + 1, last: formColumn + 1 };
}

/** The 0-based sheet column of form column 2 to 11 */
function sheetColumn(formColumn: number): number {
  return sheetColumns(formColumn).first;
}

/** The amount fields of form columns 2–4 and 7–10 */
const AMOUNT_COLUMNS = [
  [2, 'originalCost'],
  [3, 'yearChanges'],
  [4, 'totalDepreciableCost'],
  [7, 'yearDepreciation'],
  [8, 'pastAccumulatedDepreciation'],
  [9, 'totalDepreciation'],
  [10, 'netValue'],
] as const satisfies readonly (readonly [number, keyof Form1342Row])[];

const STATUTORY_RATE_COLUMN = sheetColumn(5);
const CLAIMED_RATE_COLUMN = sheetColumn(6);
const YEAR_DEPRECIATION_COLUMN = sheetColumn(7);
const NOTES_COLUMN = sheetColumn(11);

/* ------------------------------------------- cells ------------------------------------------- */

function emptyRow(): Cell[] {
  return Array.from({ length: COLUMN_COUNT }, () => null);
}

/** A row of the table: every cell bordered, with `style` on each */
function tableRow(style: CellObject = {}): Cell[] {
  return Array.from({ length: COLUMN_COUNT }, () => ({ ...TABLE_CELL, ...style }));
}

/** Writes `cell` at `column`, spanning `span` columns; the spanned cells must be null */
function put(row: Cell[], column: number, cell: CellObject, span = 1): void {
  row[column] = span > 1 ? { ...cell, columnSpan: span } : cell;
  for (let index = column + 1; index < column + span; index++) {
    row[index] = null;
  }
}

/** The date at UTC midnight, which Excel shows as that calendar date */
function toExcelDate(date: TimelessDateString): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function amountValue(value: number | null): CellObject {
  return value === null ? {} : { value, format: AMOUNT_FORMAT };
}

/** A percent (33, 12.5) as a spreadsheet fraction (0.33, 0.125) */
function rateValue(percent: number | null, format: string): CellObject {
  return percent === null ? {} : { value: percent / 100, format };
}

function statutoryRateValue(percent: number | null): CellObject {
  return rateValue(
    percent,
    percent !== null && Number.isInteger(percent) ? WHOLE_PERCENT_FORMAT : PERCENT_FORMAT,
  );
}

/** "code - text", or the text alone when the note has no code */
function noteText(note: Form1342Note): string {
  return note.code ? `${note.code} - ${note.text}` : note.text;
}

/**
 * The height (in points) of a merged cell holding `text` in `fontSize` across the whole table,
 * wrapped. Excel does not fit a row's height to a merged cell, so the rows that hold one get a
 * height estimated from the text's length.
 */
function mergedTextHeight(text: string, fontSize: number): number {
  const charactersPerLine = Math.floor((TOTAL_WIDTH * FONT_SIZE) / fontSize);
  const lines = text
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charactersPerLine)), 0);
  return Math.ceil(lines * fontSize * 1.35 + 3);
}

/** A row with one wrapped cell merged across the whole table */
function fullWidthRow(text: string | null, style: CellObject = {}): Row {
  const row = emptyRow();
  const fontSize = style.fontSize ?? FONT_SIZE;
  put(
    row,
    0,
    {
      value: text ?? undefined,
      wrap: true,
      alignVertical: 'center',
      height: text ? mergedTextHeight(text, fontSize) : undefined,
      ...style,
    },
    COLUMN_COUNT,
  );
  return row;
}

/* -------------------------------------------- rows -------------------------------------------- */

function titleRows(form: Form1342): Row[] {
  const { texts } = form;
  const formNumber = emptyRow();
  put(formNumber, COLUMN_COUNT - 1, {
    value: texts.formNumber,
    fontSize: SUBTITLE_FONT_SIZE,
    align: 'left',
  });
  const centred: CellObject = { fontWeight: 'bold', align: 'center' };
  return [
    formNumber,
    fullWidthRow(texts.ordinance, { ...centred, fontSize: TITLE_FONT_SIZE }),
    fullWidthRow(texts.regulations, centred),
    fullWidthRow(texts.subtitle, { ...centred, fontSize: SUBTITLE_FONT_SIZE }),
  ];
}

/** The value of a header field spans B to E */
const HEADER_VALUE_SPAN = 4;

function headerRows(form: Form1342): Row[] {
  const { texts, header } = form;
  const fields: [label: string, value: string | number | null][] = [
    [texts.assessingOfficeLabel, header.assessingOffice],
    [texts.taxFileNumberLabel, header.taxFileNumber],
    [texts.nameLabel, header.name],
    [texts.taxYearLabel, header.taxYear],
  ];
  return fields.map(([label, value]) => {
    const row = emptyRow();
    put(row, 0, { value: label });
    put(row, 1, { value: value ?? undefined, align: 'right' }, HEADER_VALUE_SPAN);
    return row;
  });
}

function tableHeaderRows(form: Form1342): Row[] {
  const groupHeadings = tableRow(HEADING_CELL);
  for (const heading of form.texts.groupHeadings) {
    const first = sheetColumns(heading.firstColumn).first;
    const last = sheetColumns(heading.lastColumn).last;
    put(
      groupHeadings,
      first,
      { ...HEADING_CELL, value: heading.label, fontSize: TITLE_FONT_SIZE },
      last - first + 1,
    );
  }

  const numberCell: CellObject = {
    ...TABLE_CELL,
    align: 'center',
    fontSize: COLUMN_NUMBER_FONT_SIZE,
  };
  const numbers = tableRow(numberCell);
  const labels = tableRow(HEADING_CELL);
  for (const column of form.columns) {
    const { first, last } = sheetColumns(column.number);
    put(numbers, first, { ...numberCell, value: column.number }, last - first + 1);
    if (column.subColumns) {
      for (const [index, subColumn] of column.subColumns.entries()) {
        put(labels, first + index, { ...HEADING_CELL, value: subColumn.label });
      }
    } else {
      const label = column.formulaHint ? `${column.label}\n${column.formulaHint}` : column.label;
      put(labels, first, { ...HEADING_CELL, value: label });
    }
  }
  return [groupHeadings, numbers, labels];
}

function amountCells(row: Cell[], formRow: Form1342Row, style: CellObject): void {
  for (const [formColumn, key] of AMOUNT_COLUMNS) {
    put(row, sheetColumn(formColumn), { ...TABLE_CELL, ...style, ...amountValue(formRow[key]) });
  }
}

function tableBodyRow(formRow: Form1342Row): Row {
  switch (formRow.kind) {
    case 'CATEGORY_HEADER': {
      const style: CellObject = { fontWeight: 'bold' };
      const row = tableRow(style);
      put(row, 0, { ...TABLE_CELL, ...style, value: formRow.label ?? undefined }, 3);
      put(row, STATUTORY_RATE_COLUMN, {
        ...TABLE_CELL,
        ...style,
        ...statutoryRateValue(formRow.statutoryRate),
      });
      return row;
    }
    case 'ASSET': {
      const row = tableRow();
      put(row, 0, { ...TABLE_CELL, value: formRow.description ?? undefined, wrap: true });
      const dates = [formRow.purchaseDate, formRow.activationDate];
      for (const [index, date] of dates.entries()) {
        put(row, 1 + index, {
          ...TABLE_CELL,
          ...(date ? { value: toExcelDate(date), format: DATE_FORMAT } : {}),
        });
      }
      amountCells(row, formRow, {});
      put(row, STATUTORY_RATE_COLUMN, {
        ...TABLE_CELL,
        ...statutoryRateValue(formRow.statutoryRate),
      });
      put(row, CLAIMED_RATE_COLUMN, {
        ...TABLE_CELL,
        ...rateValue(formRow.claimedRate, PERCENT_FORMAT),
      });
      put(row, NOTES_COLUMN, {
        ...TABLE_CELL,
        value: formRow.notes.map(noteText).join('\n') || undefined,
        wrap: true,
      });
      return row;
    }
    case 'CATEGORY_TOTAL':
    case 'GRAND_TOTAL': {
      const style: CellObject = { fontWeight: 'bold', topBorderStyle: 'medium' };
      const row = tableRow(style);
      put(row, 0, { ...TABLE_CELL, ...style, value: formRow.label ?? undefined }, 3);
      amountCells(row, formRow, style);
      return row;
    }
  }
}

/** The total depreciation box: its label over columns 5–6, the amount under column 7 */
function totalDepreciationRow(form: Form1342): Row {
  const row = emptyRow();
  const style: CellObject = { ...TABLE_CELL, fontWeight: 'bold' };
  put(
    row,
    STATUTORY_RATE_COLUMN,
    { ...style, value: form.texts.totalDepreciationLabel, align: 'center' },
    YEAR_DEPRECIATION_COLUMN - STATUTORY_RATE_COLUMN,
  );
  put(row, YEAR_DEPRECIATION_COLUMN, { ...style, ...amountValue(form.totalYearDepreciation) });
  return row;
}

function footerRows(form: Form1342): Row[] {
  const { footer } = form;
  const style: CellObject = { fontSize: FOOTER_FONT_SIZE };
  const line = (text: string | null) => fullWidthRow(text, style);
  return [
    line(footer.instructionsHeading),
    ...footer.instructions.map(instruction => line(`${instruction.column} - ${instruction.text}`)),
    line(footer.notesKeyHeading),
    ...footer.notesKey.map(note => line(noteText(note))),
    emptyRow(),
    line(footer.representative.line),
    line(footer.generatedLine),
  ];
}

/* ------------------------------------------ workbook ------------------------------------------ */

/**
 * Prints the sheet one page wide and as many pages tall as it takes (the template prints at a fixed
 * 61% scale). Without it, the 13 columns spill onto a second page across, cutting the merged
 * footer lines. `write-excel-file` has no option for it, so this feature adds the two attributes to
 * `<pageSetup>` and the `<sheetPr>` element (the first child of `<worksheet>`) that enables them.
 */
function fitToPageWidth() {
  return {
    files: {
      transform: {
        'xl/worksheets/sheet{id}.xml': {
          transformElementAttributes: (
            tagName: string,
            attributes: Record<string, string | number>,
          ) =>
            tagName === 'pageSetup' ? { ...attributes, fitToWidth: 1, fitToHeight: 0 } : attributes,
          transform: (xml: string) => {
            const worksheet = findElement(xml, 'worksheet');
            if (!worksheet || findElement(xml, 'sheetPr')) {
              return xml;
            }
            return prependMarkupInsideElement(
              xml,
              worksheet,
              '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>',
            );
          },
        },
      },
    },
  };
}

/** The rows of the sheet, and how many of them (through the column labels) stay frozen */
function buildForm1342SheetData(form: Form1342): { rows: Row[]; stickyRowsCount: number } {
  const head = [
    ...titleRows(form),
    emptyRow(),
    ...headerRows(form),
    emptyRow(),
    ...tableHeaderRows(form),
  ];
  const rows = [
    ...head,
    ...form.rows.map(tableBodyRow),
    emptyRow(),
    totalDepreciationRow(form),
    emptyRow(),
    ...footerRows(form),
  ];
  return { rows, stickyRowsCount: head.length };
}

/** The form 1342 model as an .xlsx workbook */
export async function buildForm1342Xlsx(form: Form1342): Promise<Buffer> {
  const { rows, stickyRowsCount } = buildForm1342SheetData(form);
  return writeXlsxFile(
    rows,
    {
      sheet: FORM_1342_XLSX_SHEET_NAME,
      rightToLeft: true,
      orientation: 'landscape',
      stickyRowsCount,
      columns: COLUMN_WIDTHS.map(width => ({ width })),
    },
    { fontFamily: FONT_FAMILY, fontSize: FONT_SIZE, features: [fitToPageWidth()] },
  ).toBuffer();
}

/** `1342_depreciation_<year>.xlsx` */
export function form1342XlsxFileName(year: number): string {
  return `1342_depreciation_${year}.xlsx`;
}
