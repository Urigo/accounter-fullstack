import { describe, expect, it } from 'vitest';
import { encodeReportFile, generateReport, type ReportData } from '../src/index.js';
import { readReportFile } from '../src/parsers/read-report-file.js';
import { validReportData1 } from './fixtures/validDataSets/data1.js';

const report: ReportData = {
  ...validReportData1,
  header: {
    ...validReportData1.header,
    businessDescription: 'תוכנה Software',
    vatFileNumber: undefined,
    isPartnership: undefined,
    taxAdjustmentEntryCount: 0,
    ifrsImplementationYear: undefined,
    partnershipProfitShare: undefined,
  },
  profitAndLoss: [
    { code: 1010, amount: 9_876_543_210 },
    { code: 6666, amount: -1234 },
    { code: 1000, amount: 0 },
  ],
};
const content = readReportFile(encodeReportFile(generateReport(report, false)));

describe('readReportFile', () => {
  it('reads the header fields back from the bytes, in the order of the file', () => {
    const values = Object.fromEntries(content.header.map(({ key, value }) => [key, value]));
    expect(values).toMatchObject({
      taxFileNumber: '123456789',
      taxYear: '2025',
      industryCode: '1234',
      businessDescription: 'תוכנה Software',
      businessType: '2',
      auditOpinionType: '1',
      amountsInThousands: '2',
    });
    expect(content.header[0]!.key).toBe('taxFileNumber');
    expect(content.header.at(-1)!.key).toBe('amountsInThousands');
    expect(content.header.every(({ label }) => label.length > 0)).toBe(true);
    // every field a header has
    expect(new Set(content.header.map(({ key }) => key))).toEqual(
      new Set(Object.keys(validReportData1.header)),
    );
  });

  it('reads an empty field as null, a count of 0 as 0, and a missing share as null', () => {
    const values = Object.fromEntries(content.header.map(({ key, value }) => [key, value]));
    expect(values).toMatchObject({
      vatFileNumber: null,
      isPartnership: null,
      taxAdjustmentEntryCount: '0',
      ifrsImplementationYear: '9999',
      partnershipProfitShare: null,
    });
  });

  it('reads the lines the file carries: negative and 0 amounts too, filler lines not', () => {
    expect(content.profitAndLoss).toEqual(report.profitAndLoss);
    expect(content.taxAdjustment).toEqual(report.taxAdjustment);
    expect(content.balanceSheet).toEqual(report.balanceSheet);
  });

  it('refuses bytes that are not a report file', () => {
    expect(() => readReportFile(new Uint8Array([1, 2, 3]))).toThrow(/incorrect length/);
  });
});
