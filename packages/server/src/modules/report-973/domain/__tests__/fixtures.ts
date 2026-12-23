import {
  regimeFamilyOf,
  type BenefitedIntangibleAsset,
  type Form973RegimeFamily,
  type PartAInput,
  type PartBInput,
  type PartBYearFigures,
  type PartCInput,
  type PartDCounterparty,
  type PartDInput,
  type PartDLine,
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
    // the rates of a preferred technological enterprise (the special one is 6% in both areas)
    technologyRates: { areaA: 7.5, other: 12 },
    ...overrides,
  };
}

/**
 * The figures of 2020 to 2024 (Y-4 to Y for tax year 2024): revenue and headcount for the five
 * years, R&D expenses for the first four. A `null` is a figure that is not known.
 */
export function partBYears(figures: {
  revenue: readonly (number | null)[];
  rdExpenses: readonly (number | null)[];
  headcount: readonly (number | null)[];
}): Record<number, PartBYearFigures> {
  return Object.fromEntries(
    [2020, 2021, 2022, 2023, 2024].map((year, index) => [
      year,
      {
        revenue: figures.revenue[index] ?? null,
        rdExpenses: figures.rdExpenses[index] ?? null,
        headcount: figures.headcount[index] ?? null,
      },
    ]),
  );
}

/**
 * Part B for an invented technological enterprise in 2024: revenue grows from NIS 8M to 16M and
 * headcount from 40 to 80, R&D is 12.5% of the average revenue, and 20 of the 80 employees are in
 * R&D. Every alternative holds except venture capital and the approval.
 */
export function partBInput(overrides: Partial<PartBInput> = {}): PartBInput {
  return {
    taxYear: 2024,
    regimes: [PTE],
    years: partBYears({
      revenue: [8_000_000, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
      rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
      headcount: [40, 50, 60, 70, 80],
    }),
    rdEmployees: 20,
    firstActivityYear: 2015,
    facts: { ventureCapital: false, innovationAuthorityApproval: false },
    ...overrides,
  };
}

/** A software asset benefited since 2022, with no product group and no opening balance. */
export function benefitedAsset(
  overrides: Partial<BenefitedIntangibleAsset> = {},
): BenefitedIntangibleAsset {
  return {
    id: 'asset-1',
    kind: 'SOFTWARE',
    description: 'מערכת דוגמה לניהול מלאי',
    developmentStartDate: '2019-06-01',
    fromYear: 2022,
    toYear: null,
    productGroup: null,
    openingQualifyingRd: 0,
    openingTotalRd: 0,
    openingAsOfYear: null,
    ...overrides,
  };
}

/**
 * A technological enterprise that passes the R&D test (10% of a flat NIS 12M revenue) and nothing
 * else: no growth, 10% R&D employees, no venture capital, no approval.
 */
export function flatPartBInput(overrides: Partial<PartBInput> = {}): PartBInput {
  return partBInput({
    years: partBYears({
      revenue: [12_000_000, 12_000_000, 12_000_000, 12_000_000, 12_000_000],
      rdExpenses: [1_200_000, 1_200_000, 1_200_000, 1_200_000],
      headcount: [60, 60, 60, 60, 60],
    }),
    rdEmployees: 6,
    ...overrides,
  });
}

/** Part C for a preferred technological enterprise in 2024 with one active software asset. */
export function partCInput(overrides: Partial<PartCInput> = {}): PartCInput {
  return {
    taxYear: 2024,
    regimes: [PTE],
    assets: [benefitedAsset()],
    ...overrides,
  };
}

// ---- Part D (stage 2, PR 14)

/** An R&D line of an invented company: direct R&D under sort code 920 in 2023, NIS 1,000. */
export function rndLine(overrides: Partial<PartDLine> = {}): PartDLine {
  return {
    chargeId: 'charge-1',
    taxCategoryId: 'tc-development',
    taxCategoryName: 'פיתוח',
    sortCode: 920,
    counterpartyId: null,
    date: '2023-03-15',
    amount: 1000,
    ...overrides,
  };
}

/** A counterparty with no role, no relation and no country: every default applies. */
export function counterparty(overrides: Partial<PartDCounterparty> & { id: string }): PartDCounterparty {
  return { name: overrides.id, rndRole: null, relation: null, country: null, ...overrides };
}

/**
 * Part D for a preferred technological enterprise in 2024 with the default software asset (R&D from
 * 2019-06-01, active from 2022) and one direct line.
 */
export function partDInput(overrides: Partial<PartDInput> = {}): PartDInput {
  return {
    taxYear: 2024,
    regimes: [PTE],
    assets: [benefitedAsset()],
    lines: [rndLine()],
    ...overrides,
  };
}
