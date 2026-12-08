import { describe, expect, it } from 'vitest';
import type { TaxIncentiveRegimeProto } from '../../types.js';
import { statutoryTaxRateOf } from '../tax-incentive-rates.js';
import { isRegimeActiveInYear, taxIncentivesForYear } from '../tax-incentives.helper.js';

let nextId = 0;
function regime(overrides: Partial<TaxIncentiveRegimeProto> = {}): TaxIncentiveRegimeProto {
  nextId += 1;
  return {
    id: `regime-${nextId}`,
    ownerId: 'owner-1',
    regime: 'PREFERRED_ENTERPRISE',
    isIndustrial: false,
    developmentArea: null,
    fromYear: 2020,
    toYear: null,
    electionYear: null,
    form908FiledOn: null,
    noticeDate: null,
    taxRulingReference: null,
    ...overrides,
  };
}

describe('isRegimeActiveInYear', () => {
  it('includes both boundary years', () => {
    const row = regime({ fromYear: 2020, toYear: 2022 });
    expect(isRegimeActiveInYear(row, 2019)).toBe(false);
    expect(isRegimeActiveInYear(row, 2020)).toBe(true);
    expect(isRegimeActiveInYear(row, 2022)).toBe(true);
    expect(isRegimeActiveInYear(row, 2023)).toBe(false);
  });

  it('treats a null toYear as open-ended', () => {
    const row = regime({ fromYear: 2020, toYear: null });
    expect(isRegimeActiveInYear(row, 2019)).toBe(false);
    expect(isRegimeActiveInYear(row, 2020)).toBe(true);
    expect(isRegimeActiveInYear(row, 2090)).toBe(true);
  });

  it('handles a single-year range', () => {
    const row = regime({ fromYear: 2021, toYear: 2021 });
    expect(isRegimeActiveInYear(row, 2020)).toBe(false);
    expect(isRegimeActiveInYear(row, 2021)).toBe(true);
    expect(isRegimeActiveInYear(row, 2022)).toBe(false);
  });
});

describe('taxIncentivesForYear', () => {
  it('returns inert defaults when there are no regimes', () => {
    expect(taxIncentivesForYear([], 2024)).toEqual({
      activeRegimes: [],
      requiresForm901a: false,
      developmentArea: null,
      claimsCapitalInvestmentLawBenefits: false,
      preferredEnterprise: false,
      beneficiaryEnterpriseNoticeDate: null,
      companyTypeCode018: null,
      benefitTypeCode102: null,
      statutoryTaxRate: null,
      statutoryTaxRates: [],
    });
  });

  it('ignores regimes outside the year', () => {
    const regimes = [
      regime({ fromYear: 2015, toYear: 2019 }),
      regime({ regime: 'SPECIAL_PREFERRED_ENTERPRISE', fromYear: 2025 }),
    ];
    const result = taxIncentivesForYear(regimes, 2024);
    expect(result.activeRegimes).toEqual([]);
    expect(result.claimsCapitalInvestmentLawBenefits).toBe(false);
  });

  describe('requiresForm901a', () => {
    it.each(['PREFERRED_ENTERPRISE', 'SPECIAL_PREFERRED_ENTERPRISE'] as const)(
      'is true for an industrial %s',
      type => {
        const result = taxIncentivesForYear([regime({ regime: type, isIndustrial: true })], 2024);
        expect(result.requiresForm901a).toBe(true);
      },
    );

    it.each(['PREFERRED_ENTERPRISE', 'SPECIAL_PREFERRED_ENTERPRISE'] as const)(
      'is false for a non-industrial %s',
      type => {
        const result = taxIncentivesForYear([regime({ regime: type, isIndustrial: false })], 2024);
        expect(result.requiresForm901a).toBe(false);
      },
    );

    it.each([
      'APPROVED_ENTERPRISE',
      'BENEFITED_ENTERPRISE',
      'PREFERRED_TECHNOLOGY_ENTERPRISE',
      'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
    ] as const)('is false for an industrial %s', type => {
      const result = taxIncentivesForYear([regime({ regime: type, isIndustrial: true })], 2024);
      expect(result.requiresForm901a).toBe(false);
    });

    it('is false when the industrial regime is not active in the year', () => {
      const rows = [regime({ isIndustrial: true, fromYear: 2018, toYear: 2023 })];
      expect(taxIncentivesForYear(rows, 2023).requiresForm901a).toBe(true);
      expect(taxIncentivesForYear(rows, 2024).requiresForm901a).toBe(false);
    });

    it('is true when only one of several active regimes qualifies', () => {
      const rows = [
        regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', isIndustrial: true }),
        regime({ regime: 'PREFERRED_ENTERPRISE', isIndustrial: true }),
      ];
      expect(taxIncentivesForYear(rows, 2024).requiresForm901a).toBe(true);
    });
  });

  describe('form 1214 defaults', () => {
    it('derives 849, 850 and codes 018 / 102 for a preferred enterprise', () => {
      const result = taxIncentivesForYear([regime()], 2024);
      expect(result.claimsCapitalInvestmentLawBenefits).toBe(true);
      expect(result.preferredEnterprise).toBe(true);
      expect(result.companyTypeCode018).toBe(2);
      expect(result.benefitTypeCode102).toBe(4);
      expect(result.beneficiaryEnterpriseNoticeDate).toBeNull();
    });

    it('maps a special preferred enterprise to preferred (4)', () => {
      const result = taxIncentivesForYear([regime({ regime: 'SPECIAL_PREFERRED_ENTERPRISE' })], 2024);
      expect(result.preferredEnterprise).toBe(true);
      expect(result.benefitTypeCode102).toBe(4);
    });

    it('maps a technology enterprise to technological (5) without field 850', () => {
      const result = taxIncentivesForYear(
        [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
        2024,
      );
      expect(result.claimsCapitalInvestmentLawBenefits).toBe(true);
      expect(result.preferredEnterprise).toBe(false);
      expect(result.companyTypeCode018).toBe(2);
      expect(result.benefitTypeCode102).toBe(5);
    });

    it('maps preferred and technology active together to 6', () => {
      const result = taxIncentivesForYear(
        [
          regime({ regime: 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE' }),
          regime({ regime: 'PREFERRED_ENTERPRISE' }),
        ],
        2024,
      );
      expect(result.benefitTypeCode102).toBe(6);
      expect(result.preferredEnterprise).toBe(true);
    });

    it('does not combine a preferred regime with a technology regime of another year', () => {
      const result = taxIncentivesForYear(
        [
          regime({ regime: 'PREFERRED_ENTERPRISE', fromYear: 2018 }),
          regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', fromYear: 2025 }),
        ],
        2024,
      );
      expect(result.benefitTypeCode102).toBe(4);
    });

    it('maps a benefited enterprise to 1 with its notice date (851/852)', () => {
      const result = taxIncentivesForYear(
        [regime({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2024-03-31' })],
        2024,
      );
      expect(result.claimsCapitalInvestmentLawBenefits).toBe(true);
      expect(result.preferredEnterprise).toBe(false);
      expect(result.beneficiaryEnterpriseNoticeDate).toBe('2024-03-31');
      expect(result.companyTypeCode018).toBe(2);
      expect(result.benefitTypeCode102).toBe(1);
    });

    it('maps an approved enterprise to 1 but derives no notice date', () => {
      const result = taxIncentivesForYear(
        [regime({ regime: 'APPROVED_ENTERPRISE', noticeDate: '2024-03-31' })],
        2024,
      );
      expect(result.benefitTypeCode102).toBe(1);
      expect(result.beneficiaryEnterpriseNoticeDate).toBeNull();
    });

    it('leaves the notice date unset when the benefited enterprise has none', () => {
      const result = taxIncentivesForYear([regime({ regime: 'BENEFITED_ENTERPRISE' })], 2024);
      expect(result.beneficiaryEnterpriseNoticeDate).toBeNull();
    });

    it('prefers the preferred code over a legacy regime active at the same time', () => {
      const result = taxIncentivesForYear(
        [regime({ regime: 'BENEFITED_ENTERPRISE' }), regime({ regime: 'PREFERRED_ENTERPRISE' })],
        2024,
      );
      expect(result.benefitTypeCode102).toBe(4);
    });

    it('reports the election year (2) when the report year is a benefited enterprise election year', () => {
      const rows = [regime({ regime: 'BENEFITED_ENTERPRISE', electionYear: 2024, fromYear: 2022 })];
      expect(taxIncentivesForYear(rows, 2024).benefitTypeCode102).toBe(2);
      // the other years of the regime claim the benefit
      expect(taxIncentivesForYear(rows, 2023).benefitTypeCode102).toBe(1);
      expect(taxIncentivesForYear(rows, 2025).benefitTypeCode102).toBe(1);
    });

    it('does not report the election year for a preferred or technology regime', () => {
      expect(
        taxIncentivesForYear([regime({ electionYear: 2024, fromYear: 2024 })], 2024)
          .benefitTypeCode102,
      ).toBe(4);
      expect(
        taxIncentivesForYear(
          [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', electionYear: 2024 })],
          2024,
        ).benefitTypeCode102,
      ).toBe(5);
    });

    it('does not report the election year for a regime that is not active that year', () => {
      const rows = [regime({ regime: 'BENEFITED_ENTERPRISE', electionYear: 2024, fromYear: 2025 })];
      expect(taxIncentivesForYear(rows, 2024).benefitTypeCode102).toBeNull();
    });

    it('derives the notice date only when it is not before the start of the tax year', () => {
      const rows = [regime({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2023-06-01' })];
      // the regime stays active in later years, but the generator rejects an older notice date
      expect(taxIncentivesForYear(rows, 2023).beneficiaryEnterpriseNoticeDate).toBe('2023-06-01');
      expect(taxIncentivesForYear(rows, 2024).beneficiaryEnterpriseNoticeDate).toBeNull();
      expect(taxIncentivesForYear(rows, 2024).claimsCapitalInvestmentLawBenefits).toBe(true);
      expect(
        taxIncentivesForYear(
          [regime({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2024-01-01' })],
          2024,
        ).beneficiaryEnterpriseNoticeDate,
      ).toBe('2024-01-01');
      expect(
        taxIncentivesForYear(
          [regime({ regime: 'BENEFITED_ENTERPRISE', noticeDate: '2023-12-31' })],
          2024,
        ).beneficiaryEnterpriseNoticeDate,
      ).toBeNull();
    });
  });

  describe('company type code 018', () => {
    const legacy = (type: 'APPROVED_ENTERPRISE' | 'BENEFITED_ENTERPRISE', toYear: number | null) =>
      regime({ regime: type, fromYear: 2015, toYear });

    it('is 2 for a legacy regime that ends later, or is open-ended', () => {
      expect(taxIncentivesForYear([legacy('BENEFITED_ENTERPRISE', 2026)], 2024).companyTypeCode018).toBe(2);
      expect(taxIncentivesForYear([legacy('APPROVED_ENTERPRISE', null)], 2024).companyTypeCode018).toBe(2);
    });

    it.each(['APPROVED_ENTERPRISE', 'BENEFITED_ENTERPRISE'] as const)(
      'is 5 in the last benefit year and 6 the year before for %s',
      type => {
        const rows = [legacy(type, 2025)];
        expect(taxIncentivesForYear(rows, 2025).companyTypeCode018).toBe(5);
        expect(taxIncentivesForYear(rows, 2024).companyTypeCode018).toBe(6);
        expect(taxIncentivesForYear(rows, 2023).companyTypeCode018).toBe(2);
        expect(taxIncentivesForYear(rows, 2026).companyTypeCode018).toBeNull();
      },
    );

    it('is 2 when a preferred or technology regime is active next to a legacy one', () => {
      const rows = [legacy('BENEFITED_ENTERPRISE', 2025), regime()];
      expect(taxIncentivesForYear(rows, 2025).companyTypeCode018).toBe(2);
    });

    it('is 2 for preferred regimes whatever their end year', () => {
      expect(taxIncentivesForYear([regime({ toYear: 2024 })], 2024).companyTypeCode018).toBe(2);
    });
  });

  describe('developmentArea', () => {
    it('is null when no regime is active or none sets it', () => {
      expect(taxIncentivesForYear([], 2024).developmentArea).toBeNull();
      expect(taxIncentivesForYear([regime()], 2024).developmentArea).toBeNull();
    });

    it('takes the area of the active regime', () => {
      const rows = [regime({ developmentArea: 'AREA_A' })];
      expect(taxIncentivesForYear(rows, 2024).developmentArea).toBe('AREA_A');
    });

    it('ignores the area of an inactive regime', () => {
      const rows = [
        regime({ developmentArea: 'AREA_A', fromYear: 2015, toYear: 2019 }),
        regime({ developmentArea: 'OTHER', fromYear: 2020 }),
      ];
      expect(taxIncentivesForYear(rows, 2024).developmentArea).toBe('OTHER');
    });
  });

  describe('statutory rate', () => {
    it('is the preferred rate outside area A and in area A', () => {
      expect(taxIncentivesForYear([regime()], 2024).statutoryTaxRate).toBe(16);
      expect(
        taxIncentivesForYear([regime({ developmentArea: 'AREA_A' })], 2024).statutoryTaxRate,
      ).toBe(7.5);
    });

    it('is null for the legacy regimes', () => {
      const rows = [regime({ regime: 'APPROVED_ENTERPRISE' }), regime({ regime: 'BENEFITED_ENTERPRISE' })];
      const result = taxIncentivesForYear(rows, 2024);
      expect(result.statutoryTaxRate).toBeNull();
      expect(result.statutoryTaxRates).toEqual([]);
    });

    it('takes the lowest rate and lists every distinct rate when regimes overlap', () => {
      const rows = [
        regime({ regime: 'PREFERRED_ENTERPRISE' }),
        regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' }),
        regime({ regime: 'APPROVED_ENTERPRISE' }),
      ];
      const result = taxIncentivesForYear(rows, 2024);
      expect(result.statutoryTaxRate).toBe(12);
      expect(result.statutoryTaxRates).toEqual([12, 16]);
    });

    it('uses the area of the other active regimes for a regime without one', () => {
      const rows = [
        regime({ regime: 'PREFERRED_ENTERPRISE', developmentArea: 'AREA_A' }),
        regime({ regime: 'SPECIAL_PREFERRED_ENTERPRISE', developmentArea: null }),
      ];
      expect(taxIncentivesForYear(rows, 2024).statutoryTaxRates).toEqual([5, 7.5]);
    });
  });

  it('orders the active regimes by regime, then first year, without mutating the input', () => {
    const technology = regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', fromYear: 2018 });
    const preferredLate = regime({ regime: 'PREFERRED_ENTERPRISE', fromYear: 2022 });
    const preferredEarly = regime({ regime: 'PREFERRED_ENTERPRISE', fromYear: 2012, toYear: 2020 });
    const input = [technology, preferredLate, preferredEarly];
    const result = taxIncentivesForYear(input, 2024);
    expect(result.activeRegimes).toEqual([preferredLate, technology]);
    expect(input).toEqual([technology, preferredLate, preferredEarly]);
  });
});

describe('statutoryTaxRateOf', () => {
  it.each([
    ['PREFERRED_ENTERPRISE', null, 2024, 16],
    ['PREFERRED_ENTERPRISE', 'OTHER', 2014, 16],
    ['PREFERRED_ENTERPRISE', 'OTHER', 2013, 12.5],
    ['PREFERRED_ENTERPRISE', 'OTHER', 2011, 15],
    ['PREFERRED_ENTERPRISE', 'OTHER', 2012, 15],
    ['PREFERRED_ENTERPRISE', 'OTHER', 2010, null],
    ['PREFERRED_ENTERPRISE', 'AREA_A', 2014, 9],
    ['PREFERRED_ENTERPRISE', 'AREA_A', 2016, 9],
    ['PREFERRED_ENTERPRISE', 'AREA_A', 2017, 7.5],
    ['PREFERRED_ENTERPRISE', 'AREA_A', 2013, 7],
    ['PREFERRED_ENTERPRISE', 'AREA_A', 2012, 10],
    ['PREFERRED_ENTERPRISE', 'AREA_A', 2010, null],
    ['SPECIAL_PREFERRED_ENTERPRISE', 'OTHER', 2024, 8],
    ['SPECIAL_PREFERRED_ENTERPRISE', 'AREA_A', 2024, 5],
    ['SPECIAL_PREFERRED_ENTERPRISE', 'OTHER', 2011, 8],
    ['SPECIAL_PREFERRED_ENTERPRISE', 'AREA_A', 2016, 5],
    ['SPECIAL_PREFERRED_ENTERPRISE', 'OTHER', 2010, null],
    ['PREFERRED_TECHNOLOGY_ENTERPRISE', 'OTHER', 2016, null],
    ['PREFERRED_TECHNOLOGY_ENTERPRISE', 'OTHER', 2024, 12],
    ['PREFERRED_TECHNOLOGY_ENTERPRISE', 'AREA_A', 2024, 7.5],
    ['SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE', 'OTHER', 2024, 6],
    ['SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE', 'AREA_A', 2024, 6],
    ['APPROVED_ENTERPRISE', 'OTHER', 2024, null],
    ['BENEFITED_ENTERPRISE', 'AREA_A', 2024, null],
  ] as const)('%s, area %s, %i -> %s', (type, area, year, expected) => {
    expect(statutoryTaxRateOf(type, area, year)).toBe(expected);
  });
});
