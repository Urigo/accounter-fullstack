import { describe, expect, it } from 'vitest';
import {
  generateUniformFormatReport,
  parseA000,
  parseUniformFormatFiles,
  ShaamFormatError,
  type ReportInput,
  type SoftwareDetails,
} from '../src/index.js';

/** What the header of INI.TXT says of the software and the business. All data is invented. */
function inputWith(
  software?: SoftwareDetails,
  business: Partial<ReportInput['business']> = {},
): ReportInput {
  return {
    business: {
      businessId: 'example',
      name: 'Example Ltd',
      taxId: '000000018',
      reportingPeriod: { startDate: '2024-01-01', endDate: '2024-12-31' },
      ...business,
    },
    documents: [],
    journalEntries: [],
    accounts: [],
    inventory: [],
    software,
  };
}

const headerLine = (input: ReportInput) =>
  generateUniformFormatReport(input).iniText.split('\r\n')[0];

const SOFTWARE: Required<SoftwareDetails> = {
  registrationNumber: '87654321',
  name: 'Example books',
  version: '2.5',
  vendorVatNumber: '000000034',
  vendorName: 'Example vendor',
};

describe('the software in the header', () => {
  it.each([undefined, {}])('claims nothing when it is not given (%j)', software => {
    const line = headerLine(inputWith(software));
    expect(line.slice(56, 64)).toBe('00000000');
    expect(line.slice(104, 113)).toBe('000000000');
    expect(parseA000(line)).toMatchObject({
      softwareName: 'unknown',
      softwareVersion: 'unknown',
      vendorName: 'unknown',
    });
  });

  it('is written as given', () => {
    const line = headerLine(inputWith(SOFTWARE));
    expect(line.slice(56, 64)).toBe('87654321');
    expect(line.slice(104, 113)).toBe('000000034');
    expect(parseA000(line)).toMatchObject({
      softwareName: 'Example books',
      softwareVersion: '2.5',
      vendorName: 'Example vendor',
    });
  });

  it('can be given in part', () => {
    const line = headerLine(inputWith({ name: 'Example books' }));
    expect(line.slice(56, 64)).toBe('00000000');
    expect(parseA000(line)).toMatchObject({ softwareName: 'Example books', vendorName: 'unknown' });
  });

  it.each<[keyof SoftwareDetails, string]>([
    ['registrationNumber', '123456789'],
    ['registrationNumber', '12-34'],
    ['name', 'x'.repeat(21)],
    ['name', ' '],
    ['version', 'x'.repeat(21)],
    ['vendorVatNumber', '1234567890'],
    ['vendorName', 'two\nlines'],
  ])('is refused, not cut, when %s is %j', (field, value) => {
    expect(() => generateUniformFormatReport(inputWith({ ...SOFTWARE, [field]: value }))).toThrow(
      ShaamFormatError,
    );
  });

  it('is not carried into files generated from parsed ones', () => {
    const { iniText, dataText } = generateUniformFormatReport(inputWith(SOFTWARE));
    expect(parseUniformFormatFiles(iniText, dataText).data).not.toHaveProperty('software');
  });
});

describe('the numbers of the business in the header', () => {
  it('are written, and read back', () => {
    const numbers = { companyRegistrarNumber: '510000008', withholdingFileNumber: '900000001' };
    const input = inputWith(undefined, numbers);
    expect(parseA000(headerLine(input))).toMatchObject({
      companyRegId: '510000008',
      withholdingFileNum: '900000001',
    });
    const { iniText, dataText } = generateUniformFormatReport(input);
    expect(parseUniformFormatFiles(iniText, dataText).data.business).toMatchObject(numbers);
  });

  it('are read back with their leading zeros', () => {
    const numbers = { companyRegistrarNumber: '000000042', withholdingFileNumber: '012345674' };
    const { iniText, dataText } = generateUniformFormatReport(inputWith(undefined, numbers));
    expect(parseUniformFormatFiles(iniText, dataText).data.business).toMatchObject(numbers);
  });

  it('are left empty when they are not given', () => {
    const { iniText, dataText } = generateUniformFormatReport(inputWith());
    const { business } = parseUniformFormatFiles(iniText, dataText).data;
    expect(business.companyRegistrarNumber).toBeUndefined();
    expect(business.withholdingFileNumber).toBeUndefined();
  });

  it.each(['1234567890', '51-000000-8'])(
    'are refused when they are not 1 to 9 digits (%s)',
    number => {
      for (const field of ['companyRegistrarNumber', 'withholdingFileNumber']) {
        expect(() =>
          generateUniformFormatReport(inputWith(undefined, { [field]: number })),
        ).toThrow(ShaamFormatError);
      }
    },
  );
});
