import { inflateRawSync } from 'node:zlib';
import xlsx from 'node-xlsx';
import { describe, expect, it } from 'vitest';
import {
  buildForm1342Xlsx,
  FORM_1342_XLSX_SHEET_NAME,
  form1342XlsxFileName,
} from '../depreciation-form-1342-xlsx.helper.js';
import {
  FORM_1342_INSTRUCTIONS,
  FORM_1342_INSTRUCTIONS_HEADING,
  FORM_1342_NOTES_KEY_HEADING,
  FORM_1342_TEXTS,
  type Form1342,
} from '../depreciation-form-1342.helper.js';
import {
  FORM_1342_FIXTURE,
  GENERATED_LINE,
  REPRESENTATIVE_LINE,
} from './fixtures/depreciation-form-1342.fixture.js';

/* ------------------------------------------ reading ------------------------------------------ */

/** One file of a zip archive (an .xlsx is one), read with the central directory */
function unzipEntry(archive: Buffer, name: string): string {
  const endOfDirectory = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const entries = archive.readUInt16LE(endOfDirectory + 10);
  let offset = archive.readUInt32LE(endOfDirectory + 16);
  for (let index = 0; index < entries; index++) {
    const method = archive.readUInt16LE(offset + 10);
    const compressedSize = archive.readUInt32LE(offset + 20);
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const localHeader = archive.readUInt32LE(offset + 42);
    const entryName = archive.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (entryName === name) {
      const dataStart =
        localHeader +
        30 +
        archive.readUInt16LE(localHeader + 26) +
        archive.readUInt16LE(localHeader + 28);
      const data = archive.subarray(dataStart, dataStart + compressedSize);
      return (method === 0 ? data : inflateRawSync(data)).toString('utf8');
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`${name} is not in the archive`);
}

type Workbook = {
  buffer: Buffer;
  sheetName: string;
  /** Raw values, by 0-based row and column */
  data: unknown[][];
  sheetXml: string;
  stylesXml: string;
};

async function readWorkbook(form: Form1342 = FORM_1342_FIXTURE): Promise<Workbook> {
  const buffer = await buildForm1342Xlsx(form);
  const [sheet] = xlsx.parse(buffer, { raw: true, cellDates: true, UTC: true, defval: null });
  return {
    buffer,
    sheetName: sheet.name,
    data: sheet.data,
    sheetXml: unzipEntry(buffer, 'xl/worksheets/sheet1.xml'),
    stylesXml: unzipEntry(buffer, 'xl/styles.xml'),
  };
}

const COLUMN_LETTERS = 'ABCDEFGHIJKLM';

function columnIndex(letter: string): number {
  return COLUMN_LETTERS.indexOf(letter);
}

/** The value of a cell such as "D15" (1-based row, as in Excel) */
function cell(workbook: Workbook, address: string): unknown {
  const [, letter, row] = /^([A-M])(\d+)$/.exec(address)!;
  return workbook.data[Number(row) - 1]?.[columnIndex(letter)];
}

/** The 1-based sheet row whose column A holds `text` */
function rowOf(workbook: Workbook, text: string): number {
  const index = workbook.data.findIndex(row => row[0] === text);
  if (index === -1) {
    throw new Error(`no row starts with ${text}`);
  }
  return index + 1;
}

function mergedRanges(workbook: Workbook): string[] {
  return [...workbook.sheetXml.matchAll(/<mergeCell ref="([^"]+)"/g)].map(match => match[1]);
}

/** The number format of a cell, from its style */
function numberFormat(workbook: Workbook, address: string): string | undefined {
  const cellXml = new RegExp(`<c r="${address}"[^>]*>`).exec(workbook.sheetXml)?.[0];
  const styleIndex = cellXml && /\bs="(\d+)"/.exec(cellXml)?.[1];
  if (styleIndex === undefined) {
    return undefined;
  }
  const cellXfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(workbook.stylesXml)![1];
  const xf = [...cellXfs.matchAll(/<xf\b[^>]*>/g)][Number(styleIndex)][0];
  const formatId = /numFmtId="(\d+)"/.exec(xf)?.[1];
  if (formatId === undefined) {
    return undefined;
  }
  return new RegExp(`<numFmt numFmtId="${formatId}" formatCode="([^"]+)"`).exec(
    workbook.stylesXml,
  )?.[1];
}

function isBold(workbook: Workbook, address: string): boolean {
  const cellXml = new RegExp(`<c r="${address}"[^>]*>`).exec(workbook.sheetXml)![0];
  const styleIndex = Number(/\bs="(\d+)"/.exec(cellXml)![1]);
  const cellXfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(workbook.stylesXml)![1];
  const xf = [...cellXfs.matchAll(/<xf\b[^>]*>/g)][styleIndex][0];
  const fontId = Number(/fontId="(\d+)"/.exec(xf)![1]);
  const fonts = /<fonts[^>]*>([\s\S]*?)<\/fonts>/.exec(workbook.stylesXml)![1];
  const font = [...fonts.matchAll(/<font\b[^>]*>([\s\S]*?)<\/font>/g)][fontId][0];
  return font.includes('<b/>');
}

/* -------------------------------------------- tests -------------------------------------------- */

describe('buildForm1342Xlsx', async () => {
  const workbook = await readWorkbook();
  const labelRow = rowOf(workbook, 'רשימת הנכסים ותיאורם');
  const iphoneRow = rowOf(workbook, 'iphone for dotan');
  const macbookRow = rowOf(workbook, 'Apple Macbook pro');
  const furnitureRow = rowOf(workbook, 'furniture');

  it('writes one right-to-left, landscape sheet', () => {
    expect(workbook.sheetName).toBe(FORM_1342_XLSX_SHEET_NAME);
    expect(workbook.sheetXml).toMatch(/<sheetView[^>]*rightToLeft="1"/);
    expect(workbook.sheetXml).toMatch(/<pageSetup[^>]*orientation="landscape"/);
  });

  it('prints one page wide', () => {
    expect(workbook.sheetXml).toMatch(/<worksheet[^>]*><sheetPr><pageSetUpPr fitToPage="1"\/>/);
    expect(workbook.sheetXml).toMatch(/<pageSetup[^>]*fitToWidth="1"[^>]*fitToHeight="0"/);
  });

  it('freezes the rows through the column labels', () => {
    expect(workbook.sheetXml).toMatch(
      new RegExp(`<pane[^>]*ySplit="${labelRow}"[^>]*state="frozen"`),
    );
  });

  it('sets the column widths from the template', () => {
    const widths = [...workbook.sheetXml.matchAll(/<col [^>]*width="([\d.]+)"/g)].map(match =>
      Number(match[1]),
    );
    expect(widths).toEqual([
      24, 13.38, 12.75, 13.38, 12.75, 13.88, 8.88, 9.25, 9.25, 10.38, 11, 13.13, 12.75,
    ]);
  });

  it('writes the title block', () => {
    expect(cell(workbook, 'M1')).toBe(FORM_1342_TEXTS.formNumber);
    expect(cell(workbook, 'A2')).toBe(FORM_1342_TEXTS.ordinance);
    expect(cell(workbook, 'A3')).toBe(FORM_1342_TEXTS.regulations);
    expect(cell(workbook, 'A4')).toBe(FORM_1342_TEXTS.subtitle);
    expect(isBold(workbook, 'A2')).toBe(true);
    expect(isBold(workbook, 'A4')).toBe(true);
    expect(mergedRanges(workbook)).toEqual(expect.arrayContaining(['A2:M2', 'A3:M3', 'A4:M4']));
  });

  it('writes the header fields as "label:" and value', () => {
    expect(workbook.data.slice(5, 9).map(row => [row[0], row[1]])).toEqual([
      ['משרד פקיד השומה:', 'תל אביב 4'],
      ['מספר תיק:', '515123456'],
      ['שם:', 'אקאונטר בע"מ'],
      ['שנת המס:', 2024],
    ]);
  });

  it('writes the group headings, column numbers and labels', () => {
    const headings = labelRow - 2;
    const numbers = labelRow - 1;
    expect(cell(workbook, `A${headings}`)).toBe('פרטי הנכסים ומחירם');
    expect(cell(workbook, `G${headings}`)).toBe('הפחת');
    expect(cell(workbook, `L${headings}`)).toBe('יתרה להפחתה');
    expect(cell(workbook, `M${headings}`)).toBe('הערות');
    expect(mergedRanges(workbook)).toEqual(
      expect.arrayContaining([`A${headings}:F${headings}`, `G${headings}:K${headings}`]),
    );

    expect(workbook.data[numbers - 1]).toEqual([1, null, null, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(mergedRanges(workbook)).toContain(`A${numbers}:C${numbers}`);

    expect(workbook.data[labelRow - 1]).toEqual([
      'רשימת הנכסים ותיאורם',
      'תאריך הרכישה או השינוי',
      'תאריך הפעלת הנכס',
      'המחיר המקורי',
      'שינויי השנה',
      'סה"כ נכסים בני פחת\n(טור 2+3)',
      'שיעור הפחת הקבוע עפ"י דין',
      'שיעור הפחת הנתבע',
      'הפחת הנתבע השנה\n(טור 4x6)',
      'פחת נצבר בשנות מס קודמות',
      'סה"כ פחת\n(טור 7+8)',
      'עלות מופחתת\n(טור 4-9)',
      'הערות',
    ]);
    expect(isBold(workbook, `F${labelRow}`)).toBe(true);
  });

  it('writes category headings with the statutory rate as a fraction', () => {
    const header = iphoneRow - 1;
    expect(cell(workbook, `A${header}`)).toBe('קבוצה 1 - מחשבים');
    expect(cell(workbook, `G${header}`)).toBe(0.33);
    expect(numberFormat(workbook, `G${header}`)).toBe('0%');
    expect(isBold(workbook, `A${header}`)).toBe(true);
    expect(mergedRanges(workbook)).toContain(`A${header}:C${header}`);

    const furnitureHeader = furnitureRow - 1;
    expect(cell(workbook, `G${furnitureHeader}`)).toBe(0.125);
    expect(numberFormat(workbook, `G${furnitureHeader}`)).toBe('0.0%');
  });

  it('writes an asset row: real dates, amounts, rates and notes', () => {
    const row = workbook.data[iphoneRow - 1];
    expect(row[1]).toEqual(new Date(Date.UTC(2024, 9, 9)));
    expect(row[2]).toEqual(new Date(Date.UTC(2024, 9, 12)));
    expect(row.slice(3, 12)).toEqual([
      null,
      225_780,
      225_780,
      0.33,
      expect.closeTo(17_853 / 225_780, 12),
      17_853,
      0,
      17_853,
      207_927,
    ]);
    expect(row[12]).toBe('חלק שנה (מ-12/10/2024)');

    expect(numberFormat(workbook, `B${iphoneRow}`)).toBe('dd/mm/yyyy');
    expect(numberFormat(workbook, `E${iphoneRow}`)).toBe('#,##0');
    expect(numberFormat(workbook, `G${iphoneRow}`)).toBe('0%');
    expect(numberFormat(workbook, `H${iphoneRow}`)).toBe('0.0%');
    expect(numberFormat(workbook, `I${iphoneRow}`)).toBe('#,##0');
    expect(isBold(workbook, `I${iphoneRow}`)).toBe(false);
  });

  it('joins the notes as "code - text", one per line', () => {
    expect(cell(workbook, `M${macbookRow}`)).toBe(
      'מכ - נמכר בתאריך 30/06/2024 בתמורה לסך של ₪5,000\nהשלמת הפחתה',
    );
    expect(cell(workbook, `F${macbookRow}`)).toBe(0);
    expect(cell(workbook, `H${macbookRow}`)).toBeNull();
    expect(cell(workbook, `G${furnitureRow}`)).toBe(0.125);
    expect(numberFormat(workbook, `G${furnitureRow}`)).toBe('0.0%');
  });

  it('writes the totals as plain values from the model, in bold', () => {
    const categoryTotal = rowOf(workbook, 'סה"כ לקבוצה מחשבים');
    const grandTotal = rowOf(workbook, 'סה"כ כללי');
    expect(workbook.data[categoryTotal - 1].slice(3, 12)).toEqual([
      11_367,
      214_413,
      225_780,
      null,
      null,
      19_853,
      -2000,
      17_853,
      207_927,
    ]);
    expect(workbook.data[grandTotal - 1].slice(3, 12)).toEqual([
      13_034,
      214_413,
      227_447,
      null,
      null,
      20_061,
      -1753,
      18_308,
      209_139,
    ]);
    expect(isBold(workbook, `I${grandTotal}`)).toBe(true);
    expect(numberFormat(workbook, `I${grandTotal}`)).toBe('#,##0');
    expect(workbook.sheetXml).not.toContain('<f>');
    expect(mergedRanges(workbook)).toContain(`A${grandTotal}:C${grandTotal}`);
  });

  it('writes the total depreciation box under column 7', () => {
    const box = rowOf(workbook, 'סה"כ כללי') + 2;
    expect(cell(workbook, `G${box}`)).toBe(FORM_1342_TEXTS.totalDepreciationLabel);
    expect(cell(workbook, `I${box}`)).toBe(20_061);
    expect(mergedRanges(workbook)).toContain(`G${box}:H${box}`);
  });

  it('writes the footer, one merged line each', () => {
    const first = rowOf(workbook, FORM_1342_INSTRUCTIONS_HEADING);
    const footer = workbook.data.slice(first - 1).map(row => row[0] ?? null);
    expect(footer).toEqual([
      FORM_1342_INSTRUCTIONS_HEADING,
      ...FORM_1342_INSTRUCTIONS.map(instruction => `${instruction.column} - ${instruction.text}`),
      FORM_1342_NOTES_KEY_HEADING,
      '* - חישוב לפי יתרה פוחתת',
      'מכ - הנכס נמכר בתאריך ... בתמורה לסך של ...',
      'גר - הנכס נגרע בתאריך ...',
      'מ - מחיר מקורי לפני קיזוז',
      'רה - רווח הון שקוזז',
      'מע - מענק השקעה שקוזז',
      null,
      REPRESENTATIVE_LINE,
      GENERATED_LINE,
    ]);
    expect(mergedRanges(workbook)).toEqual(
      expect.arrayContaining([`A${first}:M${first}`, `A${first + 1}:M${first + 1}`]),
    );
  });

  it('leaves the representative line empty when there is none', async () => {
    const withoutRepresentative = await readWorkbook({
      ...FORM_1342_FIXTURE,
      header: { ...FORM_1342_FIXTURE.header, assessingOffice: null },
      footer: {
        ...FORM_1342_FIXTURE.footer,
        representative: { name: null, license: null, line: null },
      },
    });
    const generated = rowOf(withoutRepresentative, GENERATED_LINE);
    expect(cell(withoutRepresentative, `A${generated - 1}`)).toBeNull();
    expect(cell(withoutRepresentative, `A${generated - 3}`)).toBe('מע - מענק השקעה שקוזז');
    expect(cell(withoutRepresentative, 'B6')).toBeNull();
  });

  it('names the file by year', () => {
    expect(form1342XlsxFileName(2024)).toBe('1342_depreciation_2024.xlsx');
  });
});
