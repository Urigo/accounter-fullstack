import { generateHeaderRecord } from '../src/generators/generate-header.js';
import { parseHeaderRecord } from '../src/parsers/parse-header.js';
import {
  AccountingMethod,
  AccountingSystem,
  BusinessType,
  CurrencyType,
  HeaderRecord,
  ReportingMethod,
  YesNo,
} from '../src/types/header.js';

describe('generateHeaderRecord', () => {
  it('should generate a string of the correct length', () => {
    const header: HeaderRecord = {
      taxFileNumber: '123456782',
      taxYear: '2025',
      idNumber: '987654324',
      industryCode: '1234',
      businessType: BusinessType.INDUSTRIAL,
      reportingMethod: ReportingMethod.CASH,
      accountingMethod: AccountingMethod.SINGLE_ENTRY,
      accountingSystem: AccountingSystem.MANUAL,
      includesProfitLoss: YesNo.YES,
      includesTaxAdjustment: YesNo.NO,
      includesBalanceSheet: YesNo.YES,
      currencyType: CurrencyType.SHEKELS,
      amountsInThousands: YesNo.NO,
    };

    const result = generateHeaderRecord(header);
    expect(result.length).toBe(142);
  });

  it('should format fields correctly', () => {
    const header: HeaderRecord = {
      taxFileNumber: '123456782',
      taxYear: '2025',
      idNumber: '987654324',
      industryCode: '1234',
      businessType: BusinessType.INDUSTRIAL,
      reportingMethod: ReportingMethod.CASH,
      accountingMethod: AccountingMethod.SINGLE_ENTRY,
      accountingSystem: AccountingSystem.MANUAL,
      includesProfitLoss: YesNo.YES,
      includesTaxAdjustment: YesNo.NO,
      includesBalanceSheet: YesNo.YES,
      currencyType: CurrencyType.SHEKELS,
      amountsInThousands: YesNo.NO,
    };

    const result = generateHeaderRecord(header);
    expect(result.startsWith('1234567822025987654324')).toBe(true);
    expect(result.includes('1234')).toBe(true);
  });

  // test: padding should work correctly
  it('should pad fields correctly', () => {
    const header: HeaderRecord = {
      taxFileNumber: '123455',
      taxYear: '2025',
      idNumber: '98765431',
      industryCode: '1234',
      businessDescription: 'ניסיון',
      businessType: BusinessType.INDUSTRIAL,
      reportingMethod: ReportingMethod.CASH,
      accountingMethod: AccountingMethod.SINGLE_ENTRY,
      accountingSystem: AccountingSystem.MANUAL,
      includesProfitLoss: YesNo.YES,
      includesTaxAdjustment: YesNo.NO,
      includesBalanceSheet: YesNo.YES,
      currencyType: CurrencyType.SHEKELS,
      amountsInThousands: YesNo.NO,
    };

    const result = generateHeaderRecord(header);

    // Check specific parts of the result
    expect(result.substring(0, 9)).toBe('000123455'); // taxFileNumber
    expect(result.substring(9, 13)).toBe('2025'); // taxYear
    expect(result.substring(13, 22)).toBe('098765431'); // idNumber

    // The Hebrew business description is right-aligned: padded with spaces on the left
    const businessDescriptionStart = 44; // Index where business description starts
    expect(result.substring(businessDescriptionStart, businessDescriptionStart + 44)).toBe(
      ' '.repeat(44),
    );
    expect(result.substring(businessDescriptionStart + 44, businessDescriptionStart + 50)).toBe(
      'ניסיון',
    );

    // Verify overall length is still correct
    expect(result.length).toBe(142);
  });

  it.each([
    [50, '005000'],
    [33.33, '003333'],
    [0.29, '000029'],
    [100, '010000'],
    [undefined, '999999'],
  ])('writes a partnership share of %s percent as %s, and reads it back', (share, digits) => {
    const record = generateHeaderRecord({
      taxFileNumber: '123456789',
      taxYear: '2025',
      idNumber: '987654321',
      industryCode: '1234',
      businessType: 1,
      reportingMethod: 1,
      accountingMethod: 2,
      accountingSystem: 1,
      isPartnership: 1,
      includesProfitLoss: 1,
      includesTaxAdjustment: 1,
      includesBalanceSheet: 1,
      partnershipProfitShare: share,
      currencyType: 1,
      amountsInThousands: 2,
    });
    expect(record.substring(131, 137)).toBe(digits);
    expect(parseHeaderRecord(record).partnershipProfitShare).toBe(share);
  });
});
