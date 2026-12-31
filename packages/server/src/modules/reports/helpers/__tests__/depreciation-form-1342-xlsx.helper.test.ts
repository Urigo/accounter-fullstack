import { strFromU8, unzipSync } from 'fflate';
import xlsx from 'node-xlsx';
import { describe, expect, it } from 'vitest';
import {
  addPrintTitleRows,
  buildForm1342Xlsx,
  enableFitToPage,
  FORM_1342_XLSX_SHEET_NAME,
  form1342XlsxFileName,
  readTextRightToLeft,
} from '../depreciation-form-1342-xlsx.helper.js';
import type { Form1342, Form1342Note } from '../depreciation-form-1342.helper.js';
import { FORM_1342_FIXTURE } from './fixtures/depreciation-form-1342.fixture.js';

const { texts, columns, footer } = FORM_1342_FIXTURE;

/** The template's accounting format, which shows zero as "-" */
const AMOUNT_FORMAT = '_-* #,##0_-;\\-* #,##0_-;_-* "-"??_-;_-@';

/* ------------------------------------------ reading ------------------------------------------ */

type Workbook = {
  sheetName: string;
  /** Raw values (dates as their serial numbers), by 0-based row and column */
  data: unknown[][];
  sheetXml: string;
  stylesXml: string;
  workbookXml: string;
};

async function readWorkbook(form: Form1342 = FORM_1342_FIXTURE): Promise<Workbook> {
  const buffer = await buildForm1342Xlsx(form);
  const files = unzipSync(buffer);
  const [sheet] = xlsx.parse(buffer, { raw: true, defval: null });
  return {
    sheetName: sheet.name,
    data: sheet.data,
    sheetXml: strFromU8(files['xl/worksheets/sheet1.xml']),
    stylesXml: strFromU8(files['xl/styles.xml']),
    workbookXml: strFromU8(files['xl/workbook.xml']),
  };
}

const COLUMN_LETTERS = 'ABCDEFGHIJKLM';

/** The value of a cell such as "D15" (1-based row, as in Excel) */
function cell(workbook: Workbook, address: string): unknown {
  const [, letter, row] = /^([A-M])(\d+)$/.exec(address)!;
  return workbook.data[Number(row) - 1]?.[COLUMN_LETTERS.indexOf(letter)];
}

/** The 1-based sheet row whose column A holds `text` */
function rowOf(workbook: Workbook, text: string | null): number {
  const index = workbook.data.findIndex(row => row[0] === text);
  if (index === -1) {
    throw new Error(`no row starts with ${text}`);
  }
  return index + 1;
}

/** The 1-based sheet row of a fixture row, by its ID */
function rowOfFixture(workbook: Workbook, id: string): number {
  const formRow = FORM_1342_FIXTURE.rows.find(row => row.id === id)!;
  return rowOf(workbook, formRow.kind === 'ASSET' ? formRow.description : formRow.label);
}

function mergedRanges(workbook: Workbook): string[] {
  return [...workbook.sheetXml.matchAll(/<mergeCell ref="([^"]+)"/g)].map(match => match[1]);
}

function decodeXml(text: string): string {
  return text
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

/** The `<c>` element of a cell, from the sheet XML */
function cellXml(workbook: Workbook, address: string): string {
  return new RegExp(`<c r="${address}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(workbook.sheetXml)![0];
}

/** The `<xf>` element (with its `<alignment>`) of a cell's style */
function styleXml(workbook: Workbook, address: string): string {
  const styleIndex = Number(/\bs="(\d+)"/.exec(cellXml(workbook, address))![1]);
  const cellXfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(workbook.stylesXml)![1];
  return [...cellXfs.matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)][styleIndex][0];
}

/**
 * The built-in number formats this workbook uses. A built-in format has a reserved id and no
 * `<numFmt>` entry of its own (ECMA-376 part 1, 18.8.30)
 */
const BUILT_IN_NUMBER_FORMATS: Record<string, string> = { '9': '0%', '10': '0.00%' };

/** The number format of a cell, from its style */
function numberFormat(workbook: Workbook, address: string): string | undefined {
  const formatId = /numFmtId="(\d+)"/.exec(styleXml(workbook, address))?.[1];
  if (formatId === undefined) {
    return undefined;
  }
  const code = new RegExp(`<numFmt numFmtId="${formatId}" formatCode="([^"]+)"`).exec(
    workbook.stylesXml,
  )?.[1];
  return code === undefined ? BUILT_IN_NUMBER_FORMATS[formatId] : decodeXml(code);
}

function isBold(workbook: Workbook, address: string): boolean {
  const fontId = Number(/fontId="(\d+)"/.exec(styleXml(workbook, address))![1]);
  const fonts = /<fonts[^>]*>([\s\S]*?)<\/fonts>/.exec(workbook.stylesXml)![1];
  const font = [...fonts.matchAll(/<font\b[^>]*>([\s\S]*?)<\/font>/g)][fontId][0];
  return font.includes('<b/>');
}

/** The horizontal alignment and reading order of a cell */
function alignment(workbook: Workbook, address: string) {
  const xml = /<alignment\b[^>]*\/>/.exec(styleXml(workbook, address))?.[0] ?? '';
  return {
    horizontal: /horizontal="(\w+)"/.exec(xml)?.[1],
    readingOrder: /readingOrder="(\d)"/.exec(xml)?.[1],
  };
}

function noteText(note: Form1342Note): string {
  return note.code ? `${note.code} - ${note.text}` : note.text;
}

/* -------------------------------------------- tests -------------------------------------------- */

describe('buildForm1342Xlsx', async () => {
  const workbook = await readWorkbook();
  const labelRow = rowOf(workbook, columns[0].subColumns![0].label);
  const headingsRow = labelRow - 2;
  const iphoneRow = rowOfFixture(workbook, 'computers-iphone');
  const macbookRow = rowOfFixture(workbook, 'computers-macbook');
  const furnitureRow = rowOfFixture(workbook, 'furniture-sofa');

  it('writes one right-to-left, landscape sheet', () => {
    expect(workbook.sheetName).toBe(FORM_1342_XLSX_SHEET_NAME);
    expect(workbook.sheetXml).toMatch(/<sheetView[^>]*rightToLeft="1"/);
    expect(workbook.sheetXml).toMatch(/<pageSetup[^>]*orientation="landscape"/);
  });

  it('prints one page wide', () => {
    expect(workbook.sheetXml).toMatch(/<worksheet[^>]*><sheetPr><pageSetUpPr fitToPage="1"\/>/);
    expect(workbook.sheetXml).toMatch(/<pageSetup[^>]*fitToWidth="1"[^>]*fitToHeight="0"/);
  });

  it('repeats the table header on every printed page, and freezes nothing', () => {
    expect(workbook.workbookXml).toContain(
      `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${FORM_1342_XLSX_SHEET_NAME}'!$${headingsRow}:$${labelRow}</definedName></definedNames>`,
    );
    // the defined names come after the sheets, as the schema orders them
    expect(workbook.workbookXml).toMatch(/<\/sheets><definedNames>/);
    expect(workbook.sheetXml).not.toContain('<pane');
  });

  it('sets the column widths from the template, with a wider notes column', () => {
    const widths = [...workbook.sheetXml.matchAll(/<col [^>]*width="([\d.]+)"/g)].map(match =>
      Number(match[1]),
    );
    expect(widths).toEqual([
      24, 13.38, 12.75, 13.38, 12.75, 13.88, 8.88, 9.25, 9.25, 10.38, 11, 13.13, 28,
    ]);
  });

  it('writes the title block', () => {
    expect(cell(workbook, 'M1')).toBe(texts.formNumber);
    expect(cell(workbook, 'A2')).toBe(texts.ordinance);
    expect(cell(workbook, 'A3')).toBe(texts.regulations);
    expect(cell(workbook, 'A4')).toBe(texts.subtitle);
    expect(isBold(workbook, 'A2')).toBe(true);
    expect(isBold(workbook, 'A4')).toBe(true);
    expect(mergedRanges(workbook)).toEqual(expect.arrayContaining(['A2:M2', 'A3:M3', 'A4:M4']));
  });

  it('writes the header fields with the labels as given, aligned right', () => {
    const { header } = FORM_1342_FIXTURE;
    expect(workbook.data.slice(5, 9).map(row => [row[0], row[1]])).toEqual([
      [texts.assessingOfficeLabel, header.assessingOffice],
      [texts.taxFileNumberLabel, header.taxFileNumber],
      [texts.nameLabel, header.name],
      [texts.taxYearLabel, header.taxYear],
    ]);
    expect(alignment(workbook, 'A6')).toEqual({ horizontal: 'right', readingOrder: '2' });
    expect(mergedRanges(workbook)).toContain('B6:E6');
  });

  it('writes the group headings, column numbers and labels', () => {
    const numbers = labelRow - 1;
    const [details, depreciation, balance, notes] = texts.groupHeadings;
    expect(cell(workbook, `A${headingsRow}`)).toBe(details.label);
    expect(cell(workbook, `G${headingsRow}`)).toBe(depreciation.label);
    expect(cell(workbook, `L${headingsRow}`)).toBe(balance.label);
    expect(cell(workbook, `M${headingsRow}`)).toBe(notes.label);
    expect(mergedRanges(workbook)).toEqual(
      expect.arrayContaining([`A${headingsRow}:F${headingsRow}`, `G${headingsRow}:K${headingsRow}`]),
    );

    expect(workbook.data[numbers - 1]).toEqual([1, null, null, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(mergedRanges(workbook)).toContain(`A${numbers}:C${numbers}`);

    expect(workbook.data[labelRow - 1]).toEqual(
      columns.flatMap(column =>
        column.subColumns
          ? column.subColumns.map(subColumn => subColumn.label)
          : [column.formulaHint ? `${column.label}\n${column.formulaHint}` : column.label],
      ),
    );
    expect(isBold(workbook, `F${labelRow}`)).toBe(true);
  });

  it('writes category headings with the statutory rate as a fraction', () => {
    const header = rowOfFixture(workbook, 'computers-header');
    expect(header).toBe(iphoneRow - 1);
    expect(cell(workbook, `G${header}`)).toBe(0.33);
    expect(numberFormat(workbook, `G${header}`)).toBe('0%');
    expect(isBold(workbook, `A${header}`)).toBe(true);
    expect(alignment(workbook, `A${header}`).horizontal).toBe('right');
    expect(mergedRanges(workbook)).toContain(`A${header}:C${header}`);

    const furnitureHeader = rowOfFixture(workbook, 'furniture-header');
    expect(cell(workbook, `G${furnitureHeader}`)).toBe(0.125);
    expect(numberFormat(workbook, `G${furnitureHeader}`)).toBe('0.0%');
  });

  it('writes the dates as calendar-day serials, whatever the time zone', () => {
    // 2024-10-09 and 2024-10-12: whole numbers, so no reader can shift them by a time zone
    expect(cell(workbook, `B${iphoneRow}`)).toBe(45_574);
    expect(cell(workbook, `C${iphoneRow}`)).toBe(45_577);
    expect(cellXml(workbook, `B${iphoneRow}`)).toMatch(/<v>45574<\/v>/);
    expect(numberFormat(workbook, `B${iphoneRow}`)).toBe('dd/mm/yyyy');
  });

  it('writes an asset row: amounts, rates and notes', () => {
    const iphone = FORM_1342_FIXTURE.rows.find(row => row.id === 'computers-iphone')!;
    const row = workbook.data[iphoneRow - 1];
    expect(row[0]).toBe(iphone.description);
    expect(row.slice(3, 12)).toEqual([
      null,
      iphone.yearChanges,
      iphone.totalDepreciableCost,
      iphone.statutoryRate! / 100,
      expect.closeTo(iphone.claimedRate! / 100, 12),
      iphone.yearDepreciation,
      iphone.pastAccumulatedDepreciation,
      iphone.totalDepreciation,
      iphone.netValue,
    ]);
    expect(row[12]).toBe(iphone.notes.map(noteText).join('\n'));

    expect(numberFormat(workbook, `G${iphoneRow}`)).toBe('0%');
    expect(numberFormat(workbook, `H${iphoneRow}`)).toBe('0.0%');
    for (const column of ['E', 'F', 'I', 'J', 'K', 'L']) {
      expect(numberFormat(workbook, `${column}${iphoneRow}`)).toBe(AMOUNT_FORMAT);
    }
    expect(isBold(workbook, `I${iphoneRow}`)).toBe(false);
    expect(alignment(workbook, `A${iphoneRow}`)).toEqual({ horizontal: 'right', readingOrder: '2' });
    expect(alignment(workbook, `M${iphoneRow}`)).toEqual({ horizontal: 'right', readingOrder: '2' });
    // an amount keeps the default reading order, so a minus sign stays in front of the number
    expect(alignment(workbook, `I${iphoneRow}`).readingOrder).toBeUndefined();
  });

  it('writes zero amounts as numbers, which the accounting format shows as "-"', () => {
    expect(cell(workbook, `J${iphoneRow}`)).toBe(0);
    expect(numberFormat(workbook, `J${iphoneRow}`)).toBe(AMOUNT_FORMAT);
  });

  it('joins the notes as "code - text", one per line', () => {
    const macbook = FORM_1342_FIXTURE.rows.find(row => row.id === 'computers-macbook')!;
    expect(macbook.notes.some(note => note.code)).toBe(true);
    expect(cell(workbook, `M${macbookRow}`)).toBe(macbook.notes.map(noteText).join('\n'));
    expect(cell(workbook, `G${furnitureRow}`)).toBe(0.125);
    expect(numberFormat(workbook, `G${furnitureRow}`)).toBe('0.0%');
  });

  it('writes the totals as plain values from the model, in bold', () => {
    for (const id of ['computers-total', 'grand-total']) {
      const formRow = FORM_1342_FIXTURE.rows.find(row => row.id === id)!;
      const row = rowOfFixture(workbook, id);
      expect(workbook.data[row - 1].slice(3, 12)).toEqual([
        formRow.originalCost,
        formRow.yearChanges,
        formRow.totalDepreciableCost,
        null,
        null,
        formRow.yearDepreciation,
        formRow.pastAccumulatedDepreciation,
        formRow.totalDepreciation,
        formRow.netValue,
      ]);
      expect(isBold(workbook, `I${row}`)).toBe(true);
      expect(numberFormat(workbook, `I${row}`)).toBe(AMOUNT_FORMAT);
      expect(alignment(workbook, `A${row}`).horizontal).toBe('right');
      expect(mergedRanges(workbook)).toContain(`A${row}:C${row}`);
    }
    expect(workbook.sheetXml).not.toContain('<f>');
  });

  it('writes what left the books under the grand total, as plain values in columns 4, 9 and 10', () => {
    const disposed = FORM_1342_FIXTURE.rows.find(row => row.id === 'disposed')!;
    const row = rowOfFixture(workbook, 'disposed');
    expect(row).toBe(rowOfFixture(workbook, 'grand-total') + 1);
    expect(workbook.data[row - 1].slice(3, 13)).toEqual([
      null,
      null,
      disposed.totalDepreciableCost,
      null,
      null,
      null,
      null,
      disposed.totalDepreciation,
      disposed.netValue,
      null,
    ]);
    expect(numberFormat(workbook, `K${row}`)).toBe(AMOUNT_FORMAT);
    expect(mergedRanges(workbook)).toContain(`A${row}:C${row}`);
    // tall enough for its label, which wraps over the three merged cells
    const height = new RegExp(`<row r="${row}"[^>]* ht="([\\d.]+)"`).exec(workbook.sheetXml)?.[1];
    expect(Number(height)).toBeGreaterThan(30);
  });

  it('writes the total depreciation box under the totals when nothing left the books', async () => {
    const withoutDisposals = await readWorkbook({
      ...FORM_1342_FIXTURE,
      rows: FORM_1342_FIXTURE.rows.filter(row => row.kind !== 'DISPOSED'),
    });
    const box = rowOfFixture(withoutDisposals, 'grand-total') + 2;
    expect(cell(withoutDisposals, `I${box}`)).toBe(FORM_1342_FIXTURE.totalYearDepreciation);
  });

  it('writes the total depreciation box under column 7', () => {
    const box = rowOfFixture(workbook, 'disposed') + 2;
    expect(cell(workbook, `G${box}`)).toBe(texts.totalDepreciationLabel);
    expect(cell(workbook, `I${box}`)).toBe(FORM_1342_FIXTURE.totalYearDepreciation);
    expect(numberFormat(workbook, `I${box}`)).toBe(AMOUNT_FORMAT);
    expect(mergedRanges(workbook)).toContain(`G${box}:H${box}`);
  });

  it('writes the footer as the print view does, one merged right-to-left line each', () => {
    const first = rowOf(workbook, footer.instructionsHeading);
    const lines = workbook.data.slice(first - 1).map(row => row[0] ?? null);
    expect(lines).toEqual([
      footer.instructionsHeading,
      ...footer.instructions.map(instruction => `${instruction.label} - ${instruction.text}`),
      footer.notesKeyHeading,
      ...footer.notesKey.map(noteText),
      null,
      footer.representative.line,
      footer.generatedLine,
    ]);
    expect(mergedRanges(workbook)).toEqual(
      expect.arrayContaining([`A${first}:M${first}`, `A${first + 1}:M${first + 1}`]),
    );
    for (const row of [first, first + 1, first + lines.length - 1]) {
      expect(alignment(workbook, `A${row}`)).toEqual({ horizontal: 'right', readingOrder: '2' });
    }
  });

  it('writes the representative label alone when there is no representative', async () => {
    const withoutRepresentative = await readWorkbook({
      ...FORM_1342_FIXTURE,
      header: { ...FORM_1342_FIXTURE.header, assessingOffice: null },
      footer: { ...footer, representative: { name: null, license: null, line: null } },
    });
    const generated = rowOf(withoutRepresentative, footer.generatedLine);
    expect(cell(withoutRepresentative, `A${generated - 1}`)).toBe(texts.representativeLabel);
    expect(cell(withoutRepresentative, 'B6')).toBeNull();
  });

  it('names the file by year', () => {
    expect(form1342XlsxFileName(2024)).toBe('1342_depreciation_2024.xlsx');
  });
});

describe('enableFitToPage', () => {
  const sheet = (inner: string) => `<?xml version="1.0" ?><worksheet xmlns="x">${inner}</worksheet>`;

  it('adds the sheet properties first in the worksheet', () => {
    expect(enableFitToPage(sheet('<sheetViews/><sheetData/>'))).toBe(
      sheet('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews/><sheetData/>'),
    );
  });

  it('adds the page setup properties to existing sheet properties, after a tab color', () => {
    expect(enableFitToPage(sheet('<sheetPr><tabColor rgb="FF0000"/></sheetPr><sheetData/>'))).toBe(
      sheet('<sheetPr><tabColor rgb="FF0000"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetData/>'),
    );
    expect(enableFitToPage(sheet('<sheetPr codeName="A"/><sheetData/>'))).toBe(
      sheet('<sheetPr codeName="A"><pageSetUpPr fitToPage="1"/></sheetPr><sheetData/>'),
    );
  });

  it('sets the attribute on existing page setup properties', () => {
    expect(
      enableFitToPage(sheet('<sheetPr><pageSetUpPr autoPageBreaks="0"/></sheetPr><sheetData/>')),
    ).toBe(sheet('<sheetPr><pageSetUpPr autoPageBreaks="0" fitToPage="1"/></sheetPr><sheetData/>'));
  });
});

describe('addPrintTitleRows', () => {
  const titles = { sheetIndex: 0, sheetName: "Sheet's", firstRow: 11, lastRow: 13 };
  const definedName = `<definedName name="_xlnm.Print_Titles" localSheetId="0">'Sheet''s'!$11:$13</definedName>`;

  it('fills an empty defined names element, quoting the sheet name', () => {
    expect(addPrintTitleRows('<workbook><sheets/><definedNames/><calcPr/></workbook>', titles)).toBe(
      `<workbook><sheets/><definedNames>${definedName}</definedNames><calcPr/></workbook>`,
    );
  });

  it('adds the defined names after the sheets when there are none', () => {
    expect(addPrintTitleRows('<workbook><sheets/><calcPr/></workbook>', titles)).toBe(
      `<workbook><sheets/><definedNames>${definedName}</definedNames><calcPr/></workbook>`,
    );
  });

  it('keeps other defined names, and existing print titles for the sheet', () => {
    const other = '<definedName name="Groups">Sheet1!$A$1:$B$2</definedName>';
    expect(
      addPrintTitleRows(`<workbook><definedNames>${other}</definedNames></workbook>`, titles),
    ).toBe(`<workbook><definedNames>${other}${definedName}</definedNames></workbook>`);
    const existing = `<workbook><definedNames>${definedName}</definedNames></workbook>`;
    expect(addPrintTitleRows(existing, { ...titles, firstRow: 1 })).toBe(existing);
  });
});

describe('readTextRightToLeft', () => {
  it('reads the styles without a number format right to left, and leaves the others', () => {
    const styles = (xfs: string) => `<styleSheet><cellXfs count="4">${xfs}</cellXfs></styleSheet>`;
    expect(
      readTextRightToLeft(
        styles(
          '<xf fontId="0"/>' +
            '<xf fontId="1" applyAlignment="1"><alignment horizontal="right"/></xf>' +
            '<xf numFmtId="100" applyNumberFormat="1"/>' +
            '<xf fontId="2"><protection locked="0"/></xf>',
        ),
      ),
    ).toBe(
      styles(
        '<xf fontId="0" applyAlignment="1"><alignment readingOrder="2"/></xf>' +
          '<xf fontId="1" applyAlignment="1"><alignment horizontal="right" readingOrder="2"/></xf>' +
          '<xf numFmtId="100" applyNumberFormat="1"/>' +
          '<xf fontId="2" applyAlignment="1"><alignment readingOrder="2"/><protection locked="0"/></xf>',
      ),
    );
  });
});
