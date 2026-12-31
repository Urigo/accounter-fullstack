import writeXlsxFile, { type Cell, type CellObject, type Row } from 'write-excel-file/node';
import {
  appendMarkupInsideElement,
  findElement,
  getChildElements,
  getOpeningTagMarkup,
  getOrderOfSiblings,
  getSelfClosingTagMarkup,
  insertElementMarkupAccordingToOrderOfSiblings,
  sanitizeTextContent,
  type FoundElement,
} from 'write-excel-file/utility';
import type { Form1342, Form1342Note, Form1342Row } from './depreciation-form-1342.helper.js';
import { toExcelDate, XLSX_MIME_TYPE } from './report-xlsx.helper.js';

/*
 * Form 1342 as an Excel workbook: one right-to-left, landscape sheet laid out like the accountant's
 * working paper (the `טמפלט` sheet), without its two helper columns (A and B, used there for a
 * VLOOKUP). It renders the `buildForm1342` model only: every text and every amount comes from the
 * model, joined the way the print view joins them, so the workbook agrees with the print view.
 *
 * Sheet columns:
 * - A, B, C: form column 1 (description, purchase date, activation date)
 * - D to M: form columns 2 to 11
 *
 * Every cell holds a plain value, total rows included, by decision: no SUM formulas.
 * `write-excel-file` cannot write a formula's cached result, so a viewer that does not recalculate
 * on open (LibreOffice by default, file previewers, importers) would show a SUM total as blank or
 * 0. The model's totals are the report's own, so they always agree with the rows above them.
 */

export const FORM_1342_XLSX_SHEET_NAME = 'טופס 1342';

export const FORM_1342_XLSX_MIME_TYPE = XLSX_MIME_TYPE;

/**
 * The template's widths of its columns C to O, in characters, except the notes column (M): wider
 * than the template's 12.75, because the generated notes ("מכ - נמכר בתאריך … בתמורה לסך של …")
 * are longer than the template's hand-written ones
 */
const COLUMN_WIDTHS = [
  24, 13.38, 12.75, 13.38, 12.75, 13.88, 8.88, 9.25, 9.25, 10.38, 11, 13.13, 28,
] as const;
const COLUMN_COUNT = COLUMN_WIDTHS.length;
const TOTAL_WIDTH = COLUMN_WIDTHS.reduce((sum, width) => sum + width, 0);
/** The width of the label of a total row, which spans form column 1 (A to C) */
const LABEL_WIDTH = COLUMN_WIDTHS[0] + COLUMN_WIDTHS[1] + COLUMN_WIDTHS[2];

/** The template's fonts */
const FONT_FAMILY = 'Calibri';
const FONT_SIZE = 12;
const TITLE_FONT_SIZE = 14;
const SUBTITLE_FONT_SIZE = 10;
const COLUMN_NUMBER_FONT_SIZE = 9;
const FOOTER_FONT_SIZE = 9;

/** The template's accounting format: thousands separators, and "-" for zero (as the print view) */
const AMOUNT_FORMAT = '_-* #,##0_-;\\-* #,##0_-;_-* "-"??_-;_-@';
const WHOLE_PERCENT_FORMAT = '0%';
const PERCENT_FORMAT = '0.0%';
const DATE_FORMAT = 'dd/mm/yyyy';

/** The formatting of a cell, without its value */
type CellStyle = Omit<CellObject, 'value' | 'type'>;

const BORDER: CellStyle = { borderStyle: 'thin' };
const TABLE_CELL: CellStyle = { ...BORDER, alignVertical: 'center' };
/** A text cell of the table, aligned to the start (right) of the right-to-left line */
const TABLE_TEXT_CELL: CellStyle = { ...TABLE_CELL, align: 'right' };
const HEADING_CELL: CellStyle = {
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
function tableRow(style: CellStyle = {}): Cell[] {
  return Array.from({ length: COLUMN_COUNT }, () => ({ ...TABLE_CELL, ...style }));
}

/** Writes `cell` at `column`, spanning `span` columns, and clears the cells it spans */
function put(row: Cell[], column: number, cell: CellObject, span = 1): void {
  row[column] = span > 1 ? { ...cell, columnSpan: span } : cell;
  for (let index = column + 1; index < column + span; index++) {
    row[index] = null;
  }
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

/** "code - text", or the text alone when the note has no code (as the print view) */
function noteText(note: Form1342Note): string {
  return note.code ? `${note.code} - ${note.text}` : note.text;
}

/**
 * The height (in points) of a merged cell of `width` characters (the whole table, by default)
 * holding `text` in `fontSize`, wrapped. Excel does not fit a row's height to a merged cell, so the rows that hold one get a
 * height estimated from the text's length.
 */
function mergedTextHeight(text: string, fontSize: number, width = TOTAL_WIDTH): number {
  const charactersPerLine = Math.floor((width * FONT_SIZE) / fontSize);
  const lines = text
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charactersPerLine)), 0);
  return Math.ceil(lines * fontSize * 1.35 + 3);
}

/** A row with one wrapped cell merged across the whole table */
function fullWidthRow(text: string | null, style: CellStyle = {}): Row {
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
  // the far (left) corner, as on the official form
  put(formNumber, COLUMN_COUNT - 1, {
    value: texts.formNumber,
    fontSize: SUBTITLE_FONT_SIZE,
    align: 'left',
  });
  const centred: CellStyle = { fontWeight: 'bold', align: 'center' };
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
  // the labels carry their own trailing colon
  const fields: [label: string, value: string | number | null][] = [
    [texts.assessingOfficeLabel, header.assessingOffice],
    [texts.taxFileNumberLabel, header.taxFileNumber],
    [texts.nameLabel, header.name],
    [texts.taxYearLabel, header.taxYear],
  ];
  return fields.map(([label, value]) => {
    const row = emptyRow();
    put(row, 0, { value: label, align: 'right' });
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

  const numberCell: CellStyle = {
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

function amountCells(row: Cell[], formRow: Form1342Row, style: CellStyle): void {
  for (const [formColumn, key] of AMOUNT_COLUMNS) {
    put(row, sheetColumn(formColumn), { ...TABLE_CELL, ...style, ...amountValue(formRow[key]) });
  }
}

function tableBodyRow(formRow: Form1342Row): Row {
  switch (formRow.kind) {
    case 'CATEGORY_HEADER': {
      const style: CellStyle = { fontWeight: 'bold' };
      const row = tableRow(style);
      put(row, 0, { ...TABLE_TEXT_CELL, ...style, value: formRow.label ?? undefined }, 3);
      put(row, STATUTORY_RATE_COLUMN, {
        ...TABLE_CELL,
        ...style,
        ...statutoryRateValue(formRow.statutoryRate),
      });
      return row;
    }
    case 'ASSET': {
      const row = tableRow();
      put(row, 0, { ...TABLE_TEXT_CELL, value: formRow.description ?? undefined, wrap: true });
      const dates = [formRow.purchaseDate, formRow.activationDate];
      for (const [index, date] of dates.entries()) {
        put(row, 1 + index, {
          ...TABLE_CELL,
          align: 'center',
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
        ...TABLE_TEXT_CELL,
        value: formRow.notes.map(noteText).join('\n') || undefined,
        wrap: true,
      });
      return row;
    }
    case 'CATEGORY_TOTAL':
    case 'GRAND_TOTAL': {
      const style: CellStyle = { fontWeight: 'bold', topBorderStyle: 'medium' };
      const row = tableRow(style);
      put(row, 0, { ...TABLE_TEXT_CELL, ...style, value: formRow.label ?? undefined }, 3);
      amountCells(row, formRow, style);
      return row;
    }
    case 'DISPOSED': {
      const style: CellStyle = { fontWeight: 'bold' };
      const row = tableRow(style);
      // longer than the three cells it spans, and Excel does not fit a row's height to a merged cell
      put(
        row,
        0,
        {
          ...TABLE_TEXT_CELL,
          ...style,
          value: formRow.label ?? undefined,
          wrap: true,
          height: mergedTextHeight(formRow.label ?? '', FONT_SIZE, LABEL_WIDTH),
        },
        3,
      );
      amountCells(row, formRow, style);
      return row;
    }
  }
}

/** The total depreciation box: its label over columns 5–6, the amount under column 7 */
function totalDepreciationRow(form: Form1342): Row {
  const row = emptyRow();
  const style: CellStyle = { ...TABLE_CELL, fontWeight: 'bold' };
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
  const { texts, footer } = form;
  const style: CellStyle = { fontSize: FOOTER_FONT_SIZE, align: 'right' };
  const line = (text: string | null) => fullWidthRow(text, style);
  return [
    line(footer.instructionsHeading),
    ...footer.instructions.map(instruction => line(`${instruction.label} - ${instruction.text}`)),
    line(footer.notesKeyHeading),
    ...footer.notesKey.map(note => line(noteText(note))),
    emptyRow(),
    // without a representative, the label alone, to fill in by hand (as the print view)
    line(footer.representative.line ?? texts.representativeLabel),
    line(footer.generatedLine),
  ];
}

/* -------------------------------------- XML adjustments -------------------------------------- */

/*
 * `write-excel-file` has no options for the adjustments below, so small "features" make them in the
 * generated XML, with the package's own XML helpers. Each checks what is already there before
 * adding to it, as the package asks of features.
 */

/** Rewrites the opening tag of `element` (found in `xml`) with `attributes` */
function replaceOpeningTag(
  xml: string,
  element: FoundElement,
  attributes: Record<string, string | number | boolean>,
): string {
  const tag = element.selfClosingTag
    ? getSelfClosingTagMarkup(element.tagName, attributes)
    : getOpeningTagMarkup(element.tagName, attributes);
  return (
    xml.slice(0, element.openingTagStartIndex) + tag + xml.slice(element.openingTagEndIndex + 1)
  );
}

/**
 * Enables fit-to-page printing on a worksheet (`<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`):
 * adds `<sheetPr>` where there is none, adds `<pageSetUpPr>` to an existing one, and sets the
 * attribute on an existing `<pageSetUpPr>`. Exported for tests.
 */
export function enableFitToPage(sheetXml: string): string {
  const sheetProperties = findElement(sheetXml, 'sheetPr');
  if (!sheetProperties) {
    return insertElementMarkupAccordingToOrderOfSiblings(
      sheetXml,
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>',
      getOrderOfSiblings('xl/worksheets/sheet{id}.xml', 'worksheet') ?? [],
      'worksheet',
    );
  }
  const pageSetupProperties = sheetProperties.selfClosingTag
    ? undefined
    : getChildElements(sheetXml, sheetProperties).find(child => child.tagName === 'pageSetUpPr');
  if (pageSetupProperties) {
    return replaceOpeningTag(sheetXml, pageSetupProperties, {
      ...pageSetupProperties.openingTagAttributes,
      fitToPage: 1,
    });
  }
  // CT_SheetPr: tabColor, outlinePr, pageSetUpPr
  return insertElementMarkupAccordingToOrderOfSiblings(
    sheetXml,
    '<pageSetUpPr fitToPage="1"/>',
    ['tabColor', 'outlinePr', 'pageSetUpPr'],
    'sheetPr',
    'worksheet',
  );
}

/**
 * Prints the sheet one page wide and as many pages tall as it takes (the template prints at a fixed
 * 61% scale). Without it, the 13 columns spill onto a second page across, cutting the merged
 * footer lines.
 */
export function fitToPageWidth() {
  return {
    files: {
      transform: {
        'xl/worksheets/sheet{id}.xml': {
          transformElementAttributes: (
            tagName: string,
            attributes: Record<string, string | number>,
          ) =>
            tagName === 'pageSetup' ? { ...attributes, fitToWidth: 1, fitToHeight: 0 } : attributes,
          transform: enableFitToPage,
        },
      },
    },
  };
}

type PrintTitleRows = {
  /** The 0-based position of the sheet in the workbook */
  sheetIndex: number;
  sheetName: string;
  /** 1-based */
  firstRow: number;
  /** 1-based, inclusive */
  lastRow: number;
};

/**
 * Adds a `_xlnm.Print_Titles` defined name to a workbook, so the given rows of the given sheet
 * print at the top of every page. Leaves a workbook that already has print titles for that sheet
 * as it is. Exported for tests.
 */
export function addPrintTitleRows(
  workbookXml: string,
  { sheetIndex, sheetName, firstRow, lastRow }: PrintTitleRows,
): string {
  const definedNames = findElement(workbookXml, 'definedNames');
  const existing =
    definedNames && !definedNames.selfClosingTag
      ? getChildElements(workbookXml, definedNames).find(
          child =>
            child.tagName === 'definedName' &&
            child.openingTagAttributes['name'] === '_xlnm.Print_Titles' &&
            String(child.openingTagAttributes['localSheetId']) === String(sheetIndex),
        )
      : undefined;
  if (existing) {
    return workbookXml;
  }
  const quotedSheetName = `'${sheetName.replaceAll("'", "''")}'`;
  const definedName =
    getOpeningTagMarkup('definedName', { name: '_xlnm.Print_Titles', localSheetId: sheetIndex }) +
    sanitizeTextContent(`${quotedSheetName}!$${firstRow}:$${lastRow}`) +
    '</definedName>';
  if (!definedNames) {
    return insertElementMarkupAccordingToOrderOfSiblings(
      workbookXml,
      `<definedNames>${definedName}</definedNames>`,
      getOrderOfSiblings('xl/workbook.xml', 'workbook') ?? [],
      'workbook',
    );
  }
  return appendMarkupInsideElement(workbookXml, definedNames, definedName);
}

/** Repeats the given rows of the named sheet at the top of every printed page */
function repeatRowsOnEveryPage(sheetName: string, firstRow: number, lastRow: number) {
  return {
    files: {
      transform: {
        'xl/workbook.xml': {
          transform: (xml: string, sheetsOptions: { sheet?: string }[]) => {
            const sheetIndex = sheetsOptions.findIndex(options => options.sheet === sheetName);
            return sheetIndex === -1
              ? xml
              : addPrintTitleRows(xml, { sheetIndex, sheetName, firstRow, lastRow });
          },
        },
      },
    },
  };
}

/**
 * Makes every cell style without a number format (text: labels, descriptions, notes, footer) read
 * right to left (`readingOrder="2"`). Without it, LibreOffice lays out a wrapped Hebrew line left
 * to right, putting a leading "*" or "1 -", or a trailing "'" or ".", on the wrong side. Styles
 * with a number format (amounts, rates, dates) keep the default reading order, so a negative amount
 * keeps its minus sign in front. Exported for tests.
 */
export function readTextRightToLeft(stylesXml: string): string {
  const cellFormats = findElement(stylesXml, 'cellXfs');
  if (!cellFormats || cellFormats.selfClosingTag) {
    return stylesXml;
  }
  const textFormats = getChildElements(stylesXml, cellFormats).filter(
    format => format.tagName === 'xf' && Number(format.openingTagAttributes['numFmtId'] ?? 0) === 0,
  );
  let xml = stylesXml;
  // the last first, so the positions of the earlier ones stay valid
  for (const format of textFormats.reverse()) {
    const inner = format.selfClosingTag
      ? ''
      : xml.slice(format.openingTagEndIndex + 1, format.closingTagStartIndex);
    const alignment = findElement(inner, 'alignment');
    const newInner = alignment
      ? replaceOpeningTag(inner, alignment, { ...alignment.openingTagAttributes, readingOrder: 2 })
      : // CT_Xf: alignment comes first
        getSelfClosingTagMarkup('alignment', { readingOrder: 2 }) + inner;
    const end =
      (format.selfClosingTag ? format.openingTagEndIndex : format.closingTagEndIndex!) + 1;
    xml =
      xml.slice(0, format.openingTagStartIndex) +
      getOpeningTagMarkup('xf', { ...format.openingTagAttributes, applyAlignment: 1 }) +
      newInner +
      '</xf>' +
      xml.slice(end);
  }
  return xml;
}

export function rightToLeftText() {
  return { files: { transform: { 'xl/styles.xml': { transform: readTextRightToLeft } } } };
}

/* ------------------------------------------ workbook ------------------------------------------ */

/** The rows of the sheet, and the 1-based rows of the table header (to repeat on every page) */
function buildForm1342SheetData(form: Form1342): {
  rows: Row[];
  tableHeader: { firstRow: number; lastRow: number };
} {
  const beforeTableHeader = [...titleRows(form), emptyRow(), ...headerRows(form), emptyRow()];
  const tableHeader = tableHeaderRows(form);
  const rows = [
    ...beforeTableHeader,
    ...tableHeader,
    ...form.rows.map(tableBodyRow),
    emptyRow(),
    totalDepreciationRow(form),
    emptyRow(),
    ...footerRows(form),
  ];
  return {
    rows,
    tableHeader: {
      firstRow: beforeTableHeader.length + 1,
      lastRow: beforeTableHeader.length + tableHeader.length,
    },
  };
}

/** The form 1342 model as an .xlsx workbook */
export async function buildForm1342Xlsx(form: Form1342): Promise<Buffer> {
  const { rows, tableHeader } = buildForm1342SheetData(form);
  return writeXlsxFile(
    rows,
    {
      sheet: FORM_1342_XLSX_SHEET_NAME,
      rightToLeft: true,
      orientation: 'landscape',
      columns: COLUMN_WIDTHS.map(width => ({ width })),
    },
    {
      fontFamily: FONT_FAMILY,
      fontSize: FONT_SIZE,
      features: [
        fitToPageWidth(),
        repeatRowsOnEveryPage(FORM_1342_XLSX_SHEET_NAME, tableHeader.firstRow, tableHeader.lastRow),
        rightToLeftText(),
      ],
    },
  ).toBuffer();
}

/** `1342_depreciation_<year>.xlsx` */
export function form1342XlsxFileName(year: number): string {
  return `1342_depreciation_${year}.xlsx`;
}
