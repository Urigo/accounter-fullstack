import iconv from 'iconv-lite';
import { describe, expect, it } from 'vitest';
import { encodeReportFile, generateReport, type ReportData } from '../src/index.js';
import { readReportFile } from '../src/parsers/read-report-file.js';
import { ValidationError } from '../src/types/index.js';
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
    expect(() => readReportFile(new Uint8Array([1, 2, 3]))).toThrow(ValidationError);
  });

  it('reads 0 partners and a share of 0 as 0', () => {
    const header = { ...report.header, partnershipCount: 0, partnershipProfitShare: 0 };
    const bytes = encodeReportFile(generateReport({ ...report, header }, false));
    const values = Object.fromEntries(
      readReportFile(bytes).header.map(({ key, value }) => [key, value]),
    );
    expect(values).toMatchObject({ partnershipCount: '0', partnershipProfitShare: '0' });
  });

  const record = generateReport(report, false);
  const at = (position: number, text: string) =>
    record.slice(0, position) + text + record.slice(position + text.length);
  // the first line of profit and loss: its code at 512, its amount at 517
  it.each([
    ['letters in an amount', at(517, '00000000ABCDE'), 518],
    ['a point in an amount', at(517, '000000001.234'), 518],
    ['a minus inside an amount', at(517, '0000000-01234'), 518],
    ['spaces before an amount', at(517, '         1234'), 518],
    ['a letter in a code', at(512, '0101A'), 513],
    ['a letter in the last amount', at(8611, 'A'), 8600],
    ['a letter in the file number', at(8, 'A'), 1],
    ['a letter in the type of business', at(95, 'A'), 95],
    ['a figure in the filler', at(300, '7'), 143],
    ['a line break in the description', at(50, '\n'), 45],
    ['a blank line before the record', `\r\n${record}\r\n`, 1],
    ['a second report', `${record}\r\n${record}\r\n\u001A`, 8613],
    ['a record that is one character long', `${record}0\r\n\u001A`, 8613],
    ['a record that is one character short', record.slice(0, -1), 8600],
  ])('refuses %s, and says where', (_, content, position) => {
    const read = () => readReportFile(iconv.encode(content, 'windows-1255'));
    expect(read).toThrow(ValidationError);
    expect(read).toThrow(new RegExp(`position ${position}$`));
  });

  it('reads a record without the frame of a file', () => {
    expect(readReportFile(iconv.encode(record, 'windows-1255'))).toEqual(content);
  });
});
