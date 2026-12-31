/**
 * Where everything goes on the official form 6111, in points from a page's top left corner. The
 * positions were measured on the lines of the blank PDFs in `templates/`. Every position belongs to
 * a tax year (`BOXES`); the editions of 2024 and 2025 have the same ones, so both name one map. An
 * edition that moves a box gets its own.
 */
import type { FormBox } from '@accounter/tax-form-pdf';
import type { HeaderRecord } from '../types/index.js';
import { AMOUNT_COLUMNS, AMOUNT_ROWS } from './amount-rows.js';

/** A box; with `cells`, one that is divided into a cell for each character */
export interface FieldBox extends FormBox {
  cells?: number;
}

/** The box each answer ticks, by the answer's number in the file */
export type Ticks = Readonly<Record<string, FormBox>>;

export type CompanyDetail = 'registeredName' | 'businessAddress' | 'booksAddress';
export type PreparerDetail = 'name' | 'profession' | 'licensedDealerNumber';

/** A question that is answered no, or yes with details */
export interface NoYes {
  no: FormBox;
  yes: FormBox;
}

export interface Form6111Boxes {
  /** The amount box of each code */
  codes: ReadonlyMap<number, FieldBox>;
  /** Header fields that are written */
  fields: Readonly<Partial<Record<keyof HeaderRecord, FieldBox>>>;
  /** Header fields that tick a box */
  ticks: Readonly<Partial<Record<keyof HeaderRecord, Ticks>>>;
  softwareRegistration: NoYes;
  partnership: NoYes;
  ifrs: NoYes;
  /** The share in the partnership's profits, asked again beside line 600 */
  shareAtLine600: FormBox;
  /** What the file does not have: the company's details, and who helped prepare the report */
  company: Readonly<Record<CompanyDetail, FormBox>>;
  preparer: Readonly<Record<PreparerDetail, FieldBox>>;
  /** Where the taxpayer's and the preparer's names stand beside their signatures */
  taxpayerNames: readonly FormBox[];
  preparerNames: readonly FormBox[];
  /** The file number, repeated at the top of the pages after the first */
  pageFileNumbers: readonly FieldBox[];
}

const box = (
  page: number,
  [x0, x1]: readonly [number, number],
  [top, bottom]: readonly [number, number],
  cells?: number,
): FieldBox => ({ page, x0, x1, top, bottom, ...(cells === undefined ? {} : { cells }) });

/** A tick box of page 1, from the top left corner of its printed square */
const tick = (x: number, top: number): FormBox => box(1, [x - 1, x + 8.6], [top - 0.4, top + 7.6]);

const amountBoxes = (): ReadonlyMap<number, FieldBox> =>
  new Map(
    AMOUNT_ROWS.flatMap(({ page, column, rows }) =>
      rows.map(
        ([code, top, bottom]) =>
          [code, box(page, AMOUNT_COLUMNS[column], [top, bottom], 13)] as const,
      ),
    ),
  );

const NUMBERS = [138, 152.5] as const;
const TYPE_ROW = 186.8;
const METHOD_ROW = 201.1;
const ACCOUNTING_ROW = 213.7;
const ATTACHED_ROW = 273.7;

const EDITION_2024: Form6111Boxes = {
  codes: amountBoxes(),
  fields: {
    businessDescription: box(1, [30, 282], [111, 124.5]),
    taxFileNumber: box(1, [411, 538.6], NUMBERS, 9),
    idNumber: box(1, [283.5, 411], NUMBERS, 9),
    vatFileNumber: box(1, [155.9, 283.5], NUMBERS, 9),
    // the form prints the leading 9 in the first cell
    withholdingTaxFileNumber: box(1, [42.5, 155.9], NUMBERS, 8),
    softwareRegistrationNumber: box(1, [211, 328.8], [228, 239]),
    partnershipCount: box(1, [294.8, 338.1], [241.5, 252.4]),
    partnershipProfitShare: box(1, [160.2, 198.4], [241.5, 252.4]),
    ifrsImplementationYear: box(1, [267.5, 299], [257.2, 268.2]),
    ifrsReportingOption: box(1, [194.2, 213.9], [257.2, 268.2]),
    industryCode: box(1, [37.3, 86.7], [272.5, 285], 4),
  },
  ticks: {
    businessType: {
      1: tick(446.1, TYPE_ROW),
      2: tick(369.9, TYPE_ROW),
      3: tick(299.9, TYPE_ROW),
      // "The report includes more than one business" is 4 in the file, and the form numbers it 99
      4: tick(203.9, TYPE_ROW),
      99: tick(203.9, TYPE_ROW),
    },
    reportingMethod: {
      1: tick(476.1, METHOD_ROW),
      2: tick(432.5, METHOD_ROW),
      9: tick(383.3, METHOD_ROW),
    },
    currencyType: { 1: tick(295.4, METHOD_ROW), 2: tick(221.5, METHOD_ROW) },
    amountsInThousands: { 1: tick(135, METHOD_ROW) },
    accountingMethod: { 1: tick(452.3, ACCOUNTING_ROW), 2: tick(376.2, ACCOUNTING_ROW) },
    accountingSystem: { 1: tick(134.7, ACCOUNTING_ROW), 2: tick(82.9, ACCOUNTING_ROW) },
    includesProfitLoss: { 1: tick(463.1, ATTACHED_ROW) },
    includesTaxAdjustment: { 1: tick(383.5, ATTACHED_ROW) },
    includesBalanceSheet: { 1: tick(299.1, ATTACHED_ROW) },
    auditOpinionType: {
      1: tick(163.2, 307),
      2: tick(163.2, 327.9),
      3: tick(163.2, 357.9),
      4: tick(80.5, 307),
      5: tick(80.5, 320),
      6: tick(80.5, 333),
      9: tick(80.5, 345.9),
    },
  },
  softwareRegistration: { no: tick(446.8, 228.4), yes: tick(415.8, 228.4) },
  partnership: { no: tick(440.6, 243.3), yes: tick(409.6, 243.3) },
  ifrs: { no: tick(402.5, 258.4), yes: tick(371.4, 258.4) },
  shareAtLine600: box(5, [495.5, 512.5], [748.5, 758.4]),
  company: {
    registeredName: box(1, [285, 537], [111, 124.5]),
    businessAddress: box(1, [285, 537], [165.5, 178.5]),
    booksAddress: box(1, [30, 282], [165.5, 178.5]),
  },
  preparer: {
    name: box(1, [391.5, 537], [314.5, 327]),
    profession: box(1, [304, 389], [314.5, 327]),
    licensedDealerNumber: box(1, [175.3, 302.9], [313, 327], 9),
  },
  taxpayerNames: [
    box(4, [165.1, 278.4], [732, 744.7]),
    box(5, [355.1, 454.4], [787, 799.5]),
    box(10, [165.1, 278.4], [722, 734.5]),
  ],
  preparerNames: [
    box(4, [165.1, 278.4], [787, 799.5]),
    box(5, [137.3, 236.6], [787, 799.5]),
    box(10, [165.1, 278.4], [787, 799.5]),
  ],
  pageFileNumbers: [2, 3, 4, 5, 6, 7, 8, 9, 10].map(page =>
    box(page, [28.3, 155.9], [57.5, 71.5], 9),
  ),
};

const BOXES: Readonly<Record<number, Form6111Boxes>> = {
  2024: EDITION_2024,
  2025: EDITION_2024,
};

/** Where everything goes on the form of a tax year; `undefined` for a year without a form here */
export function form6111Boxes(year: number): Form6111Boxes | undefined {
  return BOXES[year];
}
