import { describe, expect, it } from 'vitest';
import { adminBusinessUpdateSchema, toClearableText } from '../admin-businesses.helper.js';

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
