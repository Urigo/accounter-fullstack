import {
  END_OF_FILE_MARKER,
  RECORD_TERMINATOR,
  REPORT_RECORD_LENGTH,
} from '../generators/generate-report-file.js';
import { ValidationError, type HeaderRecord, type ReportEntry } from '../types/index.js';
import { fromWindows1255 } from '../utils/encoding.js';
import { parseReport } from './parse-report.js';

/** A header field as the file holds it */
export interface ReportFileField {
  key: keyof HeaderRecord;
  /** What the specification calls the field, in Hebrew */
  label: string;
  /**
   * The value; a choice is its number, and nines (9999) are how the file says there is none. A
   * share is in percent. Null when the file leaves the field empty, and for a share of nines
   */
  value: string | null;
}

/** What a 6111 file holds */
export interface ReportFileContent {
  /** Every header field, in the file's order */
  header: ReportFileField[];
  /** The lines of each section, without the empty filler lines */
  profitAndLoss: ReportEntry[];
  taxAdjustment: ReportEntry[];
  balanceSheet: ReportEntry[];
}

/** The header fields in the file's order, as the tax authority's specification names them */
const HEADER_FIELDS: readonly (readonly [keyof HeaderRecord, string])[] = [
  ['taxFileNumber', 'מספר תיק'],
  ['taxYear', 'שנת מס'],
  ['idNumber', "מס' זהות/ח.פ"],
  ['vatFileNumber', 'מס\' תיק מע"מ'],
  ['withholdingTaxFileNumber', "מס' תיק ניכויים"],
  ['industryCode', "מס' ענף"],
  ['businessDescription', 'תאור העסק'],
  ['businessType', 'סוג עסק'],
  ['reportingMethod', 'שיטת דיווח'],
  ['accountingMethod', 'שיטת חשבונאות'],
  ['accountingSystem', 'הנח"ש של העסק'],
  ['isPartnership', 'דוח זה בגין שותפות'],
  ['includesProfitLoss', 'מצורף דוח רווח הפסד'],
  ['includesTaxAdjustment', 'מצורף דוח התאמה למס'],
  ['includesBalanceSheet', 'מצורף דוח מאזן'],
  ['profitLossEntryCount', 'מספר נגררות פיסקת רווח הפסד'],
  ['taxAdjustmentEntryCount', 'מספר נגררות פיסקת התאמה למס'],
  ['balanceSheetEntryCount', 'מספר נגררות פיסקת מאזן'],
  ['ifrsImplementationYear', 'שנת מס - יישום תקני חשבונאות (IFRS)'],
  ['ifrsReportingOption', 'דווח בחלופה - יישום תקני חשבונאות'],
  ['softwareRegistrationNumber', 'מספר תעודת רישום - חייב ברישום תוכנה'],
  ['partnershipCount', 'דוח זה בגין שותפות: מספר השותפים'],
  ['partnershipProfitShare', 'דוח זה בגין שותפות: חלקי ברווחי השותפות'],
  ['currencyType', 'דיווח מטבע'],
  ['auditOpinionType', 'חוות דעת'],
  ['amountsInThousands', 'הסכום באלפי שקלים/דולרים'],
];

const COUNTS: ReadonlySet<keyof HeaderRecord> = new Set([
  'profitLossEntryCount',
  'taxAdjustmentEntryCount',
  'balanceSheetEntryCount',
]);

/** Zeros are a value of these: nines are how the file says there is none */
const ZERO_IS_A_VALUE: ReadonlySet<keyof HeaderRecord> = new Set([
  'partnershipCount',
  'partnershipProfitShare',
]);

/** What a record is made of, in order: the only field that is not digits is the description */
const RECORD_PARTS: readonly (readonly [length: number, pattern: RegExp])[] = [
  [44, /^\d*$/],
  [50, /^[^\r\n]*$/],
  [48, /^\d*$/],
  // filler that the form has no place for
  [370, /^0*$/],
  ...Array.from({ length: 3 * 150 }).flatMap(() => [
    [5, /^\d*$/] as const,
    [13, /^[\d-]\d*$/] as const,
  ]),
];

/**
 * Throws a ValidationError unless the text is exactly one record, framed as a file or not, with
 * digits wherever the file has digits. A lenient parser would read another figure from the rest.
 */
function assertOneRecord(content: string): void {
  const wrongAt = (position: number) =>
    new ValidationError(
      `The file is not one form 6111 report as it is transmitted: it is wrong at position ${position}`,
    );
  let start = 0;
  for (const [length, pattern] of RECORD_PARTS) {
    const part = content.slice(start, start + length);
    if (part.length !== length || !pattern.test(part)) {
      throw wrongAt(start + 1);
    }
    start += length;
  }
  const after = content.slice(REPORT_RECORD_LENGTH);
  if (!['', RECORD_TERMINATOR, RECORD_TERMINATOR + END_OF_FILE_MARKER].includes(after)) {
    throw wrongAt(REPORT_RECORD_LENGTH + 1);
  }
}

/**
 * Reads the bytes of a file with one report back, field by field, to show what is transmitted.
 * Throws a ValidationError for bytes that are not exactly one record. The filing rules are not
 * checked: use `parseReport` or `validateReport` for those.
 */
export function readReportFile(bytes: Uint8Array): ReportFileContent {
  const content = fromWindows1255(Buffer.from(bytes));
  assertOneRecord(content);
  const report = parseReport(content, false);
  return {
    header: HEADER_FIELDS.map(([key, label]) => {
      const value = String(report.header[key] ?? '');
      // the file fills a field that has no value with zeros
      const hasZero = value !== '' && (COUNTS.has(key) || ZERO_IS_A_VALUE.has(key));
      const isEmpty = /^0*$/.test(value) && !hasZero;
      return { key, label, value: isEmpty ? null : value };
    }),
    profitAndLoss: report.profitAndLoss,
    taxAdjustment: report.taxAdjustment,
    balanceSheet: report.balanceSheet,
  };
}
