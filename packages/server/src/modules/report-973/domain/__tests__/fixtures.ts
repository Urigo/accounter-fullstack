import {
  regimeFamilyOf,
  type Form973RegimeFamily,
  type PartAInput,
  type PartEInput,
  type PartFInput,
} from '../index.js';

/** Synthetic fixtures only: an invented company with round, made-up numbers. */
function family(type: string): Form973RegimeFamily {
  const found = regimeFamilyOf(type);
  if (!found) {
    throw new Error(`Not a form 973 regime: ${type}`);
  }
  return found;
}

export const PFE = family('PREFERRED_ENTERPRISE');
export const SPFE = family('SPECIAL_PREFERRED_ENTERPRISE');
export const PTE = family('PREFERRED_TECHNOLOGY_ENTERPRISE');
export const SPTE = family('SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE');

/** A complete Part A input for a preferred enterprise outside Area A in 2024. */
export function partAInput(overrides: Partial<PartAInput> = {}): PartAInput {
  return {
    taxYear: 2024,
    regimes: [PFE],
    identity: {
      companyName: 'חברת דוגמה בע״מ',
      fileNumber: '123456789',
      address: 'רחוב הדוגמה 1, עיר הדוגמה',
      assessingOffice: 'משרד שומה לדוגמה',
      incorporationDate: '2015-03-01',
    },
    area: { area: 'OTHER' },
    approval: { status: 'NONE', authority: null },
    vcInvestmentYear: null,
    competitive: { direct901a: true, directOverride: null, indirect: null },
    groupRevenueBillions: null,
    regulation10Applied: false,
    ...overrides,
  };
}

/** Part E: 10 and 12 employees before the benefit years, 20 in the tax year, and so on. */
export function partEInput(overrides: Partial<PartEInput['rows']> = {}): PartEInput {
  return {
    rows: {
      31: { baselineYear1: 10, baselineYear2: 12, taxYear: 20 },
      32: { baselineYear1: 15, baselineYear2: 17, taxYear: 30 },
      33: { baselineYear1: 1_000_000, baselineYear2: 1_200_000, taxYear: 2_000_000 },
      34: { baselineYear1: 1_500_000, baselineYear2: 1_700_000, taxYear: 3_000_000 },
      ...overrides,
    },
  };
}

/** Part F for a preferred enterprise outside Area A: 1,000,000 taxable and 100,000 from 991. */
export function partFInput(overrides: Partial<PartFInput> = {}): PartFInput {
  return {
    regimes: [PFE],
    area: { area: 'OTHER' },
    taxableIncomeAmount: 1_000_000,
    specialTaxableIncomeAmount: 100_000,
    statutoryRates: { areaA: 7.5, other: 16 },
    ...overrides,
  };
}
