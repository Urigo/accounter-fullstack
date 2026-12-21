import { describe, expect, it } from 'vitest';
import {
  adminBusinessUpdateSchema,
  selectAnnualId,
  toClearableText,
} from '../admin-businesses.helper.js';

describe('toClearableText', () => {
  it('keeps the stored value when the field is omitted', () => {
    expect(toClearableText(undefined)).toBeUndefined();
  });

  it('clears the stored value on null or a blank string', () => {
    expect(toClearableText(null)).toBe('');
    expect(toClearableText('')).toBe('');
    expect(toClearableText('   ')).toBe('');
  });

  it('trims a value', () => {
    expect(toClearableText('  פקיד שומה תל אביב 3 ')).toBe('פקיד שומה תל אביב 3');
  });
});

describe('adminBusinessUpdateSchema tax representation fields', () => {
  const id = '0190f1c6-3c1a-7000-8000-000000000000';

  it('trims the values and keeps empty strings', () => {
    expect(
      adminBusinessUpdateSchema.parse({
        id,
        taxAssessingOffice: ' פקיד שומה תל אביב 3 ',
        taxRepresentativeName: '',
        taxRepresentativeLicense: ' 123349 ',
      }),
    ).toEqual({
      id,
      taxAssessingOffice: 'פקיד שומה תל אביב 3',
      taxRepresentativeName: '',
      taxRepresentativeLicense: '123349',
    });
  });

  it('leaves omitted fields out', () => {
    expect(adminBusinessUpdateSchema.parse({ id })).toEqual({ id });
  });
});

describe('adminBusinessUpdateSchema form 1214 company fields', () => {
  const id = '0190f1c6-3c1a-7000-8000-000000000000';

  it('trims the values and keeps empty strings', () => {
    expect(
      adminBusinessUpdateSchema.parse({
        id,
        fax: ' 03-7654321 ',
        occupationDescription: ' פיתוח תוכנה ',
        mailingAddress: '',
        booksAddress: ' משרד רואה החשבון ',
      }),
    ).toEqual({
      id,
      fax: '03-7654321',
      occupationDescription: 'פיתוח תוכנה',
      mailingAddress: '',
      booksAddress: 'משרד רואה החשבון',
    });
  });
});

describe('adminBusinessUpdateSchema 6111 header fields', () => {
  const id = '0190f1c6-3c1a-7000-8000-000000000000';

  it('takes a 4-digit industry code and the header enums, and empty strings to clear', () => {
    expect(
      adminBusinessUpdateSchema.parse({
        id,
        industryCode: ' 6201 ',
        businessType: 'SERVICE',
        reportingMethod: 'ACCRUAL',
        accountingMethod: '',
        accountingSystem: 'COMPUTERIZED',
      }),
    ).toEqual({
      id,
      industryCode: '6201',
      businessType: 'SERVICE',
      reportingMethod: 'ACCRUAL',
      accountingMethod: '',
      accountingSystem: 'COMPUTERIZED',
    });
    expect(adminBusinessUpdateSchema.parse({ id, industryCode: '' })).toEqual({
      id,
      industryCode: '',
    });
  });

  it('refuses a malformed industry code or an unknown value', () => {
    expect(() => adminBusinessUpdateSchema.parse({ id, industryCode: '62' })).toThrow();
    expect(() => adminBusinessUpdateSchema.parse({ id, businessType: 'RETAIL' })).toThrow();
  });
});

describe('selectAnnualId', () => {
  const ids = [
    { year: 2023, id: '951400019' },
    { year: 2024, id: ' 951400027 ' },
  ];

  it('returns the trimmed id of the year', () => {
    expect(selectAnnualId(ids, 2024)).toBe('951400027');
    expect(selectAnnualId(ids, 2023)).toBe('951400019');
  });

  it('returns undefined when the year has no entry', () => {
    expect(selectAnnualId(ids, 2025)).toBeUndefined();
    expect(selectAnnualId([], 2024)).toBeUndefined();
  });

  it('returns undefined for a blank id', () => {
    expect(selectAnnualId([{ year: 2024, id: '   ' }], 2024)).toBeUndefined();
  });

  it('returns undefined when the stored column does not parse', () => {
    expect(selectAnnualId(null, 2024)).toBeUndefined();
    expect(selectAnnualId([{ year: '2024', id: '951400027' }], 2024)).toBeUndefined();
    expect(selectAnnualId('951400027', 2024)).toBeUndefined();
  });
});
