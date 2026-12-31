/**
 * The form a person signs shows exactly what the transmission file carries. The expected text is
 * worked out here from the raw characters of the file, without the package's parser, and the text on
 * the form is read from the finished PDF.
 */
import iconv from 'iconv-lite';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { findMismatches } from '@accounter/tax-form-pdf/read-back';
import {
  BALANCE_SHEET_CODE_NAMES,
  PROFIT_LOSS_CODE_NAMES,
  TAX_ADJUSTMENT_CODE_NAMES,
} from '../../src/code-names.js';
import {
  encodeReportFile,
  generateReport,
  ValidationError,
  type HeaderRecord,
  type ReportData,
  type ReportEntry,
} from '../../src/index.js';
import { form6111Boxes } from '../../src/official-form/boxes.js';
import {
  fillOfficial6111,
  findOfficial6111Mismatches,
  official6111Template,
  official6111Years,
  type FilledForm,
  type FillOfficial6111Input,
} from '../../src/official-form/index.js';
import { validReportData1 } from '../fixtures/validDataSets/data1.js';
import { officialForm } from './templates.js';

const YEARS = official6111Years();
const templates = new Map<number, Uint8Array>();
for (const year of YEARS) {
  templates.set(year, await officialForm(year));
}

/** Amounts of every size and of both signs, up to the 13 characters of the file */
const AMOUNTS = [0, 1, -1, 250_000, -48_213, 9_999_999_999_999, -999_999_999_999];
const entriesOf = (names: object): ReportEntry[] =>
  Object.keys(names).map((code, index) => ({
    code: Number(code),
    amount: AMOUNTS[index % AMOUNTS.length]! + (index % 7 === 3 ? index : 0),
  }));
const PROFIT_AND_LOSS = entriesOf(PROFIT_LOSS_CODE_NAMES);
const TAX_ADJUSTMENT = entriesOf(TAX_ADJUSTMENT_CODE_NAMES);
const BALANCE_SHEET = entriesOf(BALANCE_SHEET_CODE_NAMES);

/** The shared sample has lines the form does not: a file of codes that are on it */
const LINES = {
  profitAndLoss: [{ code: 6666, amount: 250_000 }],
  taxAdjustment: [{ code: 100, amount: 250_000 }],
  balanceSheet: [{ code: 7000, amount: 350_000 }],
};

function fileOf(
  year: number,
  header: Partial<HeaderRecord> = {},
  sections: Partial<ReportData> = {},
): Uint8Array {
  return encodeReportFile(
    generateReport(
      {
        ...validReportData1,
        ...LINES,
        ...sections,
        header: {
          ...validReportData1.header,
          taxYear: String(year),
          businessDescription: 'פיתוח תוכנה Software',
          ...header,
        },
      },
      false,
    ),
  );
}

const inputOf = (year: number, file: Uint8Array): FillOfficial6111Input => ({
  file,
  fileName: 'SHAAM6111.dat',
  fileId: 'ab12cd34ef56',
  template: templates.get(year)!,
  company: {
    registeredName: 'חברת דוגמה בע"מ',
    businessAddress: 'רחוב הדוגמה 1, תל אביב',
    booksAddress: 'רחוב הדוגמה 2, חיפה',
  },
  preparer: { name: 'דנה דוגמה', profession: 'רו"ח', licensedDealerNumber: '123456782' },
  creationDate: new Date('2026-05-31T00:00:00Z'),
});

const shownBy = ({ placed }: FilledForm): Map<string, string> => {
  const shown = new Map<string, string>();
  for (const { ref, text } of placed) {
    expect(shown.has(ref), `${ref} is shown once`).toBe(false);
    shown.set(ref, text);
  }
  return shown;
};

/** The lines of a section, from the raw characters: 5 of the code, then 13 of the amount */
function rawLines(record: string, start: number): [code: string, amount: string][] {
  return Array.from({ length: 150 }, (_, index) => record.slice(start + index * 18).slice(0, 18))
    .filter(line => !/^[0 ]*$/.test(line))
    .map(line => [
      line.slice(0, 5).replace(/^0+/, ''),
      line.slice(5).replace(/^(-?)[0 ]*(?=\d)/, '$1'),
    ]);
}

const SECTION_STARTS = { profitAndLoss: 512, taxAdjustment: 3212, balanceSheet: 5912 };

describe.each(YEARS)('fillOfficial6111, %i: the form shows what the file carries', year => {
  // a section holds 150 lines, fewer than the form has: two files cover every code
  it.each([
    ['the first lines', PROFIT_AND_LOSS.slice(0, 150), BALANCE_SHEET.slice(0, 150)],
    ['the last lines', PROFIT_AND_LOSS.slice(-150), BALANCE_SHEET.slice(-150)],
  ])('%s of every section', async (_, profitAndLoss, balanceSheet) => {
    const file = fileOf(year, {}, { profitAndLoss, balanceSheet, taxAdjustment: TAX_ADJUSTMENT });
    const input = inputOf(year, file);
    const filled = await fillOfficial6111(input);
    const record = iconv.decode(Buffer.from(file), 'windows-1255');
    const shown = shownBy(filled);

    let compared = 0;
    for (const [section, start] of Object.entries(SECTION_STARTS)) {
      const lines = rawLines(record, start);
      const onForm = [...shown].filter(([ref]) => ref.startsWith(`${section}:`));
      expect(new Map(onForm)).toEqual(
        new Map(lines.map(([code, amount]) => [`${section}:${code}`, amount])),
      );
      compared += lines.length;
    }
    expect(compared).toBeGreaterThan(330);
    expect(filled.continued).toEqual([]);
    expect(filled.pages).toBe(10);
    expect(await findMismatches(pdfjs, input.template, filled)).toEqual([]);
  });

  it('an amount other than 0 at every code, with its sign', async () => {
    // both signs at each code, so that no sign can be turned unnoticed
    const signed = (names: object, sign: number): ReportEntry[] =>
      Object.keys(names).map((code, index) => ({
        code: Number(code),
        amount: (index % 2 === 0 ? sign : -sign) * (1000 + Number(code)),
      }));
    const seen = new Set<string>();
    for (const sign of [1, -1]) {
      for (const part of [
        (all: ReportEntry[]) => all.slice(0, 150),
        (all: ReportEntry[]) => all.slice(-150),
      ]) {
        const sections = {
          profitAndLoss: part(signed(PROFIT_LOSS_CODE_NAMES, sign)),
          taxAdjustment: part(signed(TAX_ADJUSTMENT_CODE_NAMES, sign)),
          balanceSheet: part(signed(BALANCE_SHEET_CODE_NAMES, sign)),
        };
        const input = inputOf(year, fileOf(year, {}, sections));
        const filled = await fillOfficial6111(input);
        const shown = shownBy(filled);
        for (const [section, entries] of Object.entries(sections)) {
          for (const { code, amount } of entries) {
            expect(shown.get(`${section}:${code}`)).toBe(String(amount));
            seen.add(`${code}:${Math.sign(amount)}`);
          }
        }
        expect(await findMismatches(pdfjs, input.template, filled)).toEqual([]);
      }
    }
    expect(seen.size).toBe(2 * form6111Boxes(year)!.codes.size);
  });

  it('the header, with its numbers, answers and names', async () => {
    const file = fileOf(year, {
      taxFileNumber: '510000003',
      idNumber: '510000003',
      vatFileNumber: '510000003',
      withholdingTaxFileNumber: '910000005',
      industryCode: '6201',
      businessType: 4,
      reportingMethod: 9,
      currencyType: 2,
      amountsInThousands: 1,
      isPartnership: 1,
      partnershipCount: 3,
      partnershipProfitShare: 33.33,
      ifrsImplementationYear: '2019',
      ifrsReportingOption: 2,
      softwareRegistrationNumber: '12345678',
      includesBalanceSheet: 2,
      auditOpinionType: 3,
    });
    const input = inputOf(year, file);
    const filled = await fillOfficial6111(input);
    const shown = Object.fromEntries(shownBy(filled));
    expect(shown).toMatchObject({
      'header:taxFileNumber': '510000003',
      'header:idNumber': '510000003',
      'header:vatFileNumber': '510000003',
      // the form prints the 9 the number starts with
      'header:withholdingTaxFileNumber': '10000005',
      'header:industryCode': '6201',
      'header:businessDescription': 'פיתוח תוכנה Software',
      'header:partnershipCount': '3',
      'header:partnershipProfitShare': '33.33',
      'line600:partnershipProfitShare': '33.33',
      'header:ifrsImplementationYear': '2019',
      'header:ifrsReportingOption': '2',
      'header:softwareRegistrationNumber': '12345678',
      'page:10:fileNumber': '510000003',
      'company:registeredName': 'חברת דוגמה בע"מ',
      'preparer:licensedDealerNumber': '123456782',
      'page:5:taxpayer': 'חברת דוגמה בע"מ',
      'page:10:preparer': 'דנה דוגמה',
    });
    const boxes = form6111Boxes(year)!;
    const ticked = filled.placed.filter(({ text }) => text === 'X').map(({ box }) => box);
    expect(ticked).toEqual(
      expect.arrayContaining([
        boxes.ticks.businessType!['99'],
        boxes.ticks.reportingMethod!['9'],
        boxes.ticks.currencyType!['2'],
        boxes.ticks.amountsInThousands!['1'],
        boxes.ticks.accountingMethod!['2'],
        boxes.ticks.accountingSystem!['2'],
        boxes.ticks.includesProfitLoss!['1'],
        boxes.ticks.includesTaxAdjustment!['1'],
        boxes.ticks.auditOpinionType!['3'],
        boxes.softwareRegistration.yes,
        boxes.partnership.yes,
        boxes.ifrs.yes,
      ]),
    );
    expect(ticked).toHaveLength(12);
    expect(filled.continued).toEqual([]);
    expect(await findMismatches(pdfjs, input.template, filled)).toEqual([]);
  });
});

describe('fillOfficial6111', () => {
  const none: Partial<HeaderRecord> = {
    isPartnership: 2,
    partnershipCount: undefined,
    partnershipProfitShare: undefined,
    ifrsImplementationYear: undefined,
    ifrsReportingOption: 9,
    softwareRegistrationNumber: undefined,
  };

  it('answers no where the file has nines, and writes none of them', async () => {
    const filled = await fillOfficial6111(inputOf(2025, fileOf(2025, none)));
    const shown = shownBy(filled);
    const boxes = form6111Boxes(2025)!;
    const boxOf = (ref: string) => filled.placed.find(value => value.ref === ref)?.box;
    expect(boxOf('question:partnership')).toEqual(boxes.partnership.no);
    expect(boxOf('question:ifrs')).toEqual(boxes.ifrs.no);
    expect(boxOf('question:softwareRegistration')).toEqual(boxes.softwareRegistration.no);
    expect([...shown.values()].filter(text => /^9+$/.test(text))).toEqual([]);
    // the currency is asked only of who reports by the dollar regulations
    expect(shown.has('header:currencyType')).toBe(false);
  });

  it('lists a line that has no box on the continuation sheet, and says so', async () => {
    const profitAndLoss = [
      { code: 1010, amount: 700 },
      { code: 4321, amount: -55 },
    ];
    const input = inputOf(2025, fileOf(2025, none, { profitAndLoss }));
    const filled = await fillOfficial6111(input);
    expect(filled.continued).toEqual([
      { ref: 'profitAndLoss:4321', label: 'רווח והפסד, שדה 4321', text: '-55' },
    ]);
    expect(filled.pages).toBe(11);
    expect(await findMismatches(pdfjs, input.template, filled)).toEqual([]);
  });

  it('keeps both amounts of a code that is in the file twice', async () => {
    const profitAndLoss = [
      { code: 1010, amount: 700 },
      { code: 1010, amount: 800 },
    ];
    const filled = await fillOfficial6111(inputOf(2025, fileOf(2025, none, { profitAndLoss })));
    expect(shownBy(filled).get('profitAndLoss:1010')).toBe('700');
    expect(filled.continued.map(({ text }) => text)).toEqual(['800']);
  });

  it('keeps a line of another section off the box of its code', async () => {
    const sections = {
      profitAndLoss: [{ code: 7000, amount: 11 }],
      balanceSheet: [{ code: 7000, amount: 22 }],
    };
    const input = inputOf(2025, fileOf(2025, none, sections));
    const filled = await fillOfficial6111(input);
    expect(shownBy(filled).get('balanceSheet:7000')).toBe('22');
    expect(filled.continued).toEqual([
      { ref: 'profitAndLoss:7000', label: 'רווח והפסד, שדה 7000', text: '11' },
    ]);
    expect(await findMismatches(pdfjs, input.template, filled)).toEqual([]);
  });

  it('writes a share of 0, which is not the nines of no share', async () => {
    const header = { ...none, isPartnership: 1, partnershipCount: 2, partnershipProfitShare: 0 };
    const shown = shownBy(await fillOfficial6111(inputOf(2025, fileOf(2025, header))));
    expect(shown.get('header:partnershipProfitShare')).toBe('0');
    expect(shown.get('line600:partnershipProfitShare')).toBe('0');
  });

  it('answers neither no nor yes when the file does not say whether it is a partnership', async () => {
    const header = { ...none, isPartnership: undefined, partnershipCount: 2 };
    const shown = shownBy(await fillOfficial6111(inputOf(2025, fileOf(2025, header))));
    expect(shown.has('question:partnership')).toBe(false);
    expect(shown.get('header:partnershipCount')).toBe('2');
  });

  it('names a value that is too long for its box', async () => {
    const input = inputOf(2025, fileOf(2025, none));
    const long = 'חברה לדוגמה עם שם ארוך מאוד '.repeat(6).trim();
    const filled = await fillOfficial6111({ ...input, company: { businessAddress: long } });
    expect(filled.continued).toMatchObject([{ ref: 'company:businessAddress', text: long }]);
  });

  it('leaves what is not known for a pen', async () => {
    const input = { ...inputOf(2025, fileOf(2025, none)), company: {}, preparer: {} };
    const refs = [...shownBy(await fillOfficial6111(input)).keys()];
    expect(refs.filter(ref => /^(company|preparer)|taxpayer|:preparer/.test(ref))).toEqual([]);
  });

  it('refuses a year without a form', async () => {
    expect(official6111Template(2023)).toBeUndefined();
    await expect(fillOfficial6111(inputOf(2025, fileOf(2023)))).rejects.toThrow(/2023/);
  });

  it('refuses bytes that are not one report', async () => {
    const file = fileOf(2025, none);
    file.set([0x41], 520);
    await expect(fillOfficial6111(inputOf(2025, file))).rejects.toThrow(ValidationError);
  });
});

describe('findOfficial6111Mismatches', () => {
  it('finds nothing in the form of the file, and the line that differs in that of another', async () => {
    const lines = (amount: number) => ({ profitAndLoss: [{ code: 1010, amount }] });
    const input = inputOf(2025, fileOf(2025, {}, lines(700)));
    const other = inputOf(2025, fileOf(2025, {}, lines(701)));
    const { pdf } = await fillOfficial6111(input);
    expect(await findOfficial6111Mismatches(pdfjs, input, pdf)).toEqual([]);
    const mismatches = await findOfficial6111Mismatches(pdfjs, other, pdf);
    expect(mismatches).toEqual([expect.stringContaining('profitAndLoss:1010')]);
  });
});
