import { describe, expect, it } from 'vitest';
import {
  computeDonationsTaxCredit,
  DONATIONS_CREDIT_AMOUNTS_BY_YEAR,
} from '../donations-tax-credit.helper.js';

/* The section 46 credit of a company. The donations and the income are made up. */

const compute = (input: Partial<Parameters<typeof computeDonationsTaxCredit>[0]> = {}) =>
  computeDonationsTaxCredit({
    year: 2025,
    donations: 10_000,
    taxableIncome: 100_000,
    taxDue: 23_000,
    corporateTaxRate: 0.23,
    ...input,
  });

describe('computeDonationsTaxCredit', () => {
  it('credits the corporate tax rate of the donations', () => {
    expect(compute()).toEqual({
      credit: 2300,
      uncreditedDonations: 0,
      amountsMissing: false,
      warnings: [],
    });
  });

  it('needs donations of more than the minimum, not equal to it', () => {
    const atMinimum = compute({ donations: 207 });
    expect(atMinimum).toMatchObject({ credit: 0, uncreditedDonations: 207 });
    expect(atMinimum.warnings).toEqual([expect.stringContaining('more than 207')]);
    expect(compute({ donations: 208 })).toMatchObject({ credit: 47.84, warnings: [] });
  });

  it('caps the donations at 30% of the taxable income', () => {
    const result = compute({ donations: 30_000.5 });
    expect(result).toMatchObject({ credit: 6900, uncreditedDonations: 0.5 });
    expect(result.warnings).toEqual([expect.stringContaining('Donations of 0.5 in 2025')]);
  });

  it("caps the donations at the year's shekel cap when it is lower", () => {
    const { cap } = DONATIONS_CREDIT_AMOUNTS_BY_YEAR[2025]!;
    const result = compute({
      donations: cap + 1000,
      taxableIncome: cap * 10,
      taxDue: cap * 2.3,
    });
    expect(result.credit).toBeCloseTo(cap * 0.23, 2);
    expect(result.uncreditedDonations).toBe(1000);
  });

  it('has a ceiling of 0 in a loss year', () => {
    const result = compute({ taxableIncome: 0, taxDue: 0 });
    expect(result).toMatchObject({ credit: 0, uncreditedDonations: 10_000 });
    expect(result.warnings).toHaveLength(1);
  });

  it('never credits more than the tax due, and warns of the rest', () => {
    const result = compute({ taxDue: 1150 });
    expect(result).toMatchObject({ credit: 1150, uncreditedDonations: 5000 });
    expect(result.warnings).toEqual([expect.stringContaining('1150 of it is unused')]);
  });

  it('computes no credit for a year whose amounts are missing, and warns', () => {
    const result = compute({ year: 2010 });
    expect(result).toMatchObject({
      credit: 0,
      uncreditedDonations: 10_000,
      amountsMissing: true,
    });
    expect(result.warnings).toEqual([expect.stringContaining('No tax credit is computed')]);
  });

  it.each([0, -500])('says nothing in a year with donations of %d', donations => {
    expect(compute({ donations, year: 2010 })).toEqual({
      credit: 0,
      uncreditedDonations: 0,
      amountsMissing: false,
      warnings: [],
    });
  });
});
