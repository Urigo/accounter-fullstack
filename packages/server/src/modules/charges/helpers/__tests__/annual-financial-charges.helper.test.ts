import { describe, expect, it } from 'vitest';
import {
  findAnnualFinancialCharge,
  getFinancialChargeYear,
} from '../annual-financial-charges.helper.js';

const charge = (id: string, taxCategoryId: string, userDescription?: string) => ({
  id,
  tax_category_id: taxCategoryId,
  user_description: userDescription ?? null,
  business_array: [] as string[],
});

describe('getFinancialChargeYear', () => {
  it.each([
    ['Revaluation charge for 2025-12-31', 2025],
    ['Bank deposits revaluation charge for 2025-12-31', 2025],
    ['Tax expenses charge for 2025', 2025],
    ['Vacation reserves charge for 2024', 2024],
    ['No year here', null],
    [undefined, null],
  ])('reads %s as %s', (description, expected) => {
    expect(getFinancialChargeYear({ user_description: description })).toBe(expected);
  });
});

describe('findAnnualFinancialCharge', () => {
  it('returns a dated charge by its tax category, whatever its description says', () => {
    const dated = charge('dated', 'cat-tax', 'Custom renamed description');
    expect(
      findAnnualFinancialCharge({
        datedCharges: [dated],
        allFinancialCharges: [dated],
        taxCategoryId: 'cat-tax',
        year: 2025,
      })?.id,
    ).toBe('dated');
  });

  it('keeps the legacy business_array fallback for old charges without a tax category', () => {
    const legacy = { ...charge('legacy', 'other', 'Revaluation charge for 2025'), tax_category_id: null };
    legacy.business_array = ['cat-reval'];
    expect(
      findAnnualFinancialCharge({
        datedCharges: [legacy],
        allFinancialCharges: [legacy],
        taxCategoryId: 'cat-reval',
        year: 2025,
      })?.id,
    ).toBe('legacy');
  });

  it('finds a ledger-less charge by the year in its description', () => {
    const y2024 = charge('tax-2024', 'cat-tax', 'Tax expenses charge for 2024');
    const y2025 = charge('tax-2025', 'cat-tax', 'Tax expenses charge for 2025');
    expect(
      findAnnualFinancialCharge({
        datedCharges: [],
        allFinancialCharges: [y2024, y2025],
        taxCategoryId: 'cat-tax',
        year: 2025,
      })?.id,
    ).toBe('tax-2025');
  });

  it('accepts an edited description as long as it still names the year', () => {
    const edited = charge('tax-2025', 'cat-tax', 'Tax charge 2025 — accountant note');
    expect(
      findAnnualFinancialCharge({
        datedCharges: [],
        allFinancialCharges: [edited],
        taxCategoryId: 'cat-tax',
        year: 2025,
      })?.id,
    ).toBe('tax-2025');
  });

  it('accepts a single yearless charge of that category', () => {
    const yearless = charge('tax-2025', 'cat-tax', 'Tax charge (description edited)');
    expect(
      findAnnualFinancialCharge({
        datedCharges: [],
        allFinancialCharges: [yearless],
        taxCategoryId: 'cat-tax',
        year: 2025,
      })?.id,
    ).toBe('tax-2025');
  });

  it('does not guess between several yearless charges of the same category', () => {
    const a = charge('a', 'cat-tax', 'Tax charge (edited)');
    const b = charge('b', 'cat-tax', 'Another charge');
    expect(
      findAnnualFinancialCharge({
        datedCharges: [],
        allFinancialCharges: [a, b],
        taxCategoryId: 'cat-tax',
        year: 2025,
      }),
    ).toBeUndefined();
  });

  it('returns undefined when the category is not configured', () => {
    expect(
      findAnnualFinancialCharge({
        datedCharges: [],
        allFinancialCharges: [charge('a', 'cat-tax', '2025')],
        taxCategoryId: null,
        year: 2025,
      }),
    ).toBeUndefined();
  });
});
