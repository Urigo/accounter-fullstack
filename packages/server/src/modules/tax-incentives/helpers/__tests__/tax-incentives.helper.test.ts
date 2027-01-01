import { describe, expect, it } from 'vitest';
import type { TaxIncentiveRegimeProto } from '../../types.js';
import { statutoryTaxRateOf, statutoryTaxRatesOf } from '../tax-incentive-rates.js';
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
    areaAShare: null,
    fromYear: 2020,
    toYear: null,
    electionYear: null,
    form908FiledOn: null,
    noticeDate: null,
    taxRulingReference: null,
    approvalStatus: null,
    approvalAuthority: null,
    approvalDate: null,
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
      requiresForm973: false,
      technologyEnterprise: false,
      firstBenefitYear: null,
      developmentArea: null,
      areaAShare: null,
      approval: null,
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

    it('maps a technology enterprise to technological (5), with field 850', () => {
      const result = taxIncentivesForYear(
        [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })],
        2024,
      );
      expect(result.claimsCapitalInvestmentLawBenefits).toBe(true);
      expect(result.preferredEnterprise).toBe(true);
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

  describe('requiresForm973', () => {
    it.each([
      'PREFERRED_ENTERPRISE',
      'SPECIAL_PREFERRED_ENTERPRISE',
      'PREFERRED_TECHNOLOGY_ENTERPRISE',
      'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
    ] as const)('is true for an active %s, industrial or not', type => {
      expect(
        taxIncentivesForYear([regime({ regime: type, isIndustrial: false })], 2024).requiresForm973,
      ).toBe(true);
      expect(
        taxIncentivesForYear([regime({ regime: type, isIndustrial: true })], 2024).requiresForm973,
      ).toBe(true);
    });

    it('is false for the legacy regimes only, and with no regime', () => {
      expect(taxIncentivesForYear([], 2024).requiresForm973).toBe(false);
      const legacy = [
        regime({ regime: 'APPROVED_ENTERPRISE' }),
        regime({ regime: 'BENEFITED_ENTERPRISE' }),
      ];
      expect(taxIncentivesForYear(legacy, 2024).requiresForm973).toBe(false);
    });

    it('is false when the form 973 regime is not active in the year', () => {
      const rows = [regime({ fromYear: 2015, toYear: 2019 })];
      expect(taxIncentivesForYear(rows, 2024).requiresForm973).toBe(false);
    });

    it('is true when one of several active regimes qualifies', () => {
      const rows = [regime({ regime: 'APPROVED_ENTERPRISE' }), regime({ regime: 'PREFERRED_ENTERPRISE' })];
      expect(taxIncentivesForYear(rows, 2024).requiresForm973).toBe(true);
    });
  });

  describe('technologyEnterprise', () => {
    it('is true only when a technology regime is active', () => {
      expect(taxIncentivesForYear([regime()], 2024).technologyEnterprise).toBe(false);
      expect(
        taxIncentivesForYear([regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' })], 2024)
          .technologyEnterprise,
      ).toBe(true);
      expect(
        taxIncentivesForYear([regime({ regime: 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE' })], 2024)
          .technologyEnterprise,
      ).toBe(true);
      expect(
        taxIncentivesForYear(
          [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', fromYear: 2025 })],
          2024,
        ).technologyEnterprise,
      ).toBe(false);
    });

    it('marks field 850 (preferred / technological enterprise) for either family', () => {
      for (const type of [
        'PREFERRED_ENTERPRISE',
        'SPECIAL_PREFERRED_ENTERPRISE',
        'PREFERRED_TECHNOLOGY_ENTERPRISE',
        'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
      ] as const) {
        expect(taxIncentivesForYear([regime({ regime: type })], 2024).preferredEnterprise).toBe(
          true,
        );
      }
      for (const type of ['APPROVED_ENTERPRISE', 'BENEFITED_ENTERPRISE'] as const) {
        expect(taxIncentivesForYear([regime({ regime: type })], 2024).preferredEnterprise).toBe(
          false,
        );
      }
      // a regime of another year does not count
      expect(
        taxIncentivesForYear(
          [regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', fromYear: 2025 })],
          2024,
        ).preferredEnterprise,
      ).toBe(false);
    });
  });

  describe('firstBenefitYear', () => {
    it('is null with no form 973 regime started by the year', () => {
      expect(taxIncentivesForYear([], 2024).firstBenefitYear).toBeNull();
      expect(
        taxIncentivesForYear([regime({ regime: 'APPROVED_ENTERPRISE', fromYear: 2005 })], 2024)
          .firstBenefitYear,
      ).toBeNull();
      expect(taxIncentivesForYear([regime({ fromYear: 2025 })], 2024).firstBenefitYear).toBeNull();
    });

    it('is the earliest fromYear of the four regimes that started by the year', () => {
      const rows = [
        regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', fromYear: 2018 }),
        regime({ regime: 'PREFERRED_ENTERPRISE', fromYear: 2014 }),
        regime({ regime: 'SPECIAL_PREFERRED_ENTERPRISE', fromYear: 2016 }),
        regime({ regime: 'APPROVED_ENTERPRISE', fromYear: 2003 }),
        regime({ regime: 'PREFERRED_ENTERPRISE', fromYear: 2030 }),
      ];
      expect(taxIncentivesForYear(rows, 2024).firstBenefitYear).toBe(2014);
      expect(taxIncentivesForYear(rows, 2017).firstBenefitYear).toBe(2014);
      expect(taxIncentivesForYear(rows, 2015).firstBenefitYear).toBe(2014);
      expect(taxIncentivesForYear(rows, 2013).firstBenefitYear).toBeNull();
    });

    it('counts a regime that ended before the year: it is still the first year of the company', () => {
      const rows = [
        regime({ regime: 'PREFERRED_ENTERPRISE', fromYear: 2012, toYear: 2018 }),
        regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', fromYear: 2019 }),
      ];
      const result = taxIncentivesForYear(rows, 2024);
      expect(result.activeRegimes.map(r => r.regime)).toEqual(['PREFERRED_TECHNOLOGY_ENTERPRISE']);
      expect(result.firstBenefitYear).toBe(2012);
    });
  });

  describe('areaAShare', () => {
    it('is the share of the regime the development area is read from', () => {
      const rows = [regime({ developmentArea: 'DISTRIBUTED', areaAShare: 40 })];
      const result = taxIncentivesForYear(rows, 2024);
      expect(result.developmentArea).toBe('DISTRIBUTED');
      expect(result.areaAShare).toBe(40);
    });

    it('is null for an area that is not distributed, and for an inactive regime', () => {
      expect(taxIncentivesForYear([regime({ developmentArea: 'AREA_A' })], 2024).areaAShare).toBeNull();
      const rows = [
        regime({ developmentArea: 'DISTRIBUTED', areaAShare: 40, fromYear: 2015, toYear: 2019 }),
        regime({ developmentArea: 'OTHER', fromYear: 2020 }),
      ];
      expect(taxIncentivesForYear(rows, 2024).areaAShare).toBeNull();
    });

    it('follows the same precedence as developmentArea (regime order)', () => {
      const rows = [
        regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', developmentArea: 'DISTRIBUTED', areaAShare: 25 }),
        regime({ regime: 'PREFERRED_ENTERPRISE', developmentArea: 'DISTRIBUTED', areaAShare: 60 }),
      ];
      const result = taxIncentivesForYear(rows, 2024);
      expect(result.activeRegimes[0].regime).toBe('PREFERRED_ENTERPRISE');
      expect(result.areaAShare).toBe(60);
    });

    it('is 0 for a distributed regime with no income in area A (not null)', () => {
      const rows = [regime({ developmentArea: 'DISTRIBUTED', areaAShare: 0 })];
      expect(taxIncentivesForYear(rows, 2024).areaAShare).toBe(0);
    });
  });

  describe('approval', () => {
    const approved = (overrides: Partial<TaxIncentiveRegimeProto> = {}) =>
      regime({
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'INVESTMENT_AUTHORITY',
        approvalDate: '2021-03-04',
        ...overrides,
      });

    it('is null when no active form 973 regime records a status', () => {
      expect(taxIncentivesForYear([], 2024).approval).toBeNull();
      expect(taxIncentivesForYear([regime()], 2024).approval).toBeNull();
    });

    it('carries the status, authority and date of the active regime', () => {
      expect(taxIncentivesForYear([approved()], 2024).approval).toEqual({
        status: 'RECEIVED',
        authority: 'INVESTMENT_AUTHORITY',
        date: '2021-03-04',
      });
      expect(
        taxIncentivesForYear([regime({ approvalStatus: 'REQUESTED' })], 2024).approval,
      ).toEqual({ status: 'REQUESTED', authority: null, date: null });
      expect(taxIncentivesForYear([regime({ approvalStatus: 'NONE' })], 2024).approval).toEqual({
        status: 'NONE',
        authority: null,
        date: null,
      });
    });

    it('ignores an inactive regime and a regime outside the form 973 family', () => {
      const rows = [
        approved({ fromYear: 2015, toYear: 2019 }),
        approved({ regime: 'APPROVED_ENTERPRISE' }),
        regime({ regime: 'SPECIAL_PREFERRED_ENTERPRISE', approvalStatus: 'NONE' }),
      ];
      expect(taxIncentivesForYear(rows, 2024).approval?.status).toBe('NONE');
      expect(
        taxIncentivesForYear([approved({ regime: 'BENEFITED_ENTERPRISE' })], 2024).approval,
      ).toBeNull();
    });

    it('lets RECEIVED win over REQUESTED over NONE, whatever the regime order', () => {
      const technologyReceived = approved({
        regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
        approvalAuthority: 'INNOVATION_AUTHORITY',
        approvalDate: '2022-01-01',
      });
      const preferredNone = regime({ regime: 'PREFERRED_ENTERPRISE', approvalStatus: 'NONE' });
      const preferredRequested = regime({
        regime: 'SPECIAL_PREFERRED_ENTERPRISE',
        approvalStatus: 'REQUESTED',
      });
      expect(
        taxIncentivesForYear([preferredNone, technologyReceived], 2024).approval,
      ).toEqual({ status: 'RECEIVED', authority: 'INNOVATION_AUTHORITY', date: '2022-01-01' });
      expect(
        taxIncentivesForYear([preferredNone, preferredRequested], 2024).approval?.status,
      ).toBe('REQUESTED');
    });

    describe('with a regime whose status is not recorded', () => {
      const preferredNone = regime({ regime: 'PREFERRED_ENTERPRISE', approvalStatus: 'NONE' });
      const preferredRequested = regime({
        regime: 'PREFERRED_ENTERPRISE',
        approvalStatus: 'REQUESTED',
      });
      const technologyUnknown = regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' });

      it('leaves the status open when the winner is NONE', () => {
        expect(taxIncentivesForYear([preferredNone, technologyUnknown], 2024).approval).toEqual({
          status: null,
          authority: null,
          date: null,
        });
      });

      it('leaves the status open when the winner is REQUESTED', () => {
        expect(taxIncentivesForYear([technologyUnknown, preferredRequested], 2024).approval).toEqual(
          { status: null, authority: null, date: null },
        );
      });

      it('keeps RECEIVED: an approval received is definitive', () => {
        expect(taxIncentivesForYear([approved(), technologyUnknown], 2024).approval).toEqual({
          status: 'RECEIVED',
          authority: 'INVESTMENT_AUTHORITY',
          date: '2021-03-04',
        });
      });

      it('is unchanged when every active form 973 regime is recorded', () => {
        const technologyNone = regime({
          regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
          approvalStatus: 'NONE',
        });
        expect(taxIncentivesForYear([preferredNone, technologyNone], 2024).approval?.status).toBe(
          'NONE',
        );
        expect(
          taxIncentivesForYear([preferredRequested, technologyNone], 2024).approval?.status,
        ).toBe('REQUESTED');
      });

      it('ignores unrecorded regimes that are inactive or outside the form 973 family', () => {
        const rows = [
          preferredNone,
          regime({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', fromYear: 2015, toYear: 2019 }),
          regime({ regime: 'APPROVED_ENTERPRISE' }),
        ];
        expect(taxIncentivesForYear(rows, 2024).approval?.status).toBe('NONE');
      });
    });

    it('falls back field by field among the regimes with the winning status', () => {
      const rows = [
        // first in regime order, received, but with no authority or date recorded yet
        regime({ regime: 'PREFERRED_ENTERPRISE', approvalStatus: 'RECEIVED' }),
        approved({
          regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
          approvalAuthority: 'INNOVATION_AUTHORITY',
          approvalDate: '2022-01-01',
        }),
        approved({
          regime: 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
          approvalAuthority: 'TAX_AUTHORITY',
          approvalDate: '2023-01-01',
        }),
        // another status: its data is never taken
        regime({
          regime: 'SPECIAL_PREFERRED_ENTERPRISE',
          approvalStatus: 'REQUESTED',
        }),
      ];
      expect(taxIncentivesForYear(rows, 2024).approval).toEqual({
        status: 'RECEIVED',
        authority: 'INNOVATION_AUTHORITY',
        date: '2022-01-01',
      });
      // authority and date can come from different rows
      const split = [
        regime({ regime: 'PREFERRED_ENTERPRISE', approvalStatus: 'RECEIVED', approvalDate: '2021-05-05' }),
        regime({
          regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
          approvalStatus: 'RECEIVED',
          approvalAuthority: 'INVESTMENT_AUTHORITY',
        }),
      ];
      expect(taxIncentivesForYear(split, 2024).approval).toEqual({
        status: 'RECEIVED',
        authority: 'INVESTMENT_AUTHORITY',
        date: '2021-05-05',
      });
    });

    it('takes the first regime in regime order among equal statuses', () => {
      const rows = [
        approved({ regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE', approvalAuthority: 'INNOVATION_AUTHORITY' }),
        approved({ regime: 'PREFERRED_ENTERPRISE', approvalAuthority: 'TAX_AUTHORITY' }),
      ];
      expect(taxIncentivesForYear(rows, 2024).approval?.authority).toBe('TAX_AUTHORITY');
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

    it('lists both the area A and the other-area rate for a distributed regime', () => {
      const rows = [regime({ developmentArea: 'DISTRIBUTED', areaAShare: 30 })];
      const result = taxIncentivesForYear(rows, 2024);
      expect(result.statutoryTaxRates).toEqual([7.5, 16]);
      expect(result.statutoryTaxRate).toBe(7.5);
    });

    it('lists one rate for a distributed regime whose two rates are equal', () => {
      const rows = [
        regime({
          regime: 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
          developmentArea: 'DISTRIBUTED',
          areaAShare: 30,
        }),
      ];
      expect(taxIncentivesForYear(rows, 2024).statutoryTaxRates).toEqual([6]);
    });

    it('gives a regime without an area the distributed area of another active regime', () => {
      const rows = [
        regime({ regime: 'PREFERRED_ENTERPRISE', developmentArea: 'DISTRIBUTED', areaAShare: 30 }),
        regime({ regime: 'SPECIAL_PREFERRED_ENTERPRISE', developmentArea: null }),
      ];
      expect(taxIncentivesForYear(rows, 2024).statutoryTaxRates).toEqual([5, 7.5, 8, 16]);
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

describe('statutoryTaxRateOf and statutoryTaxRatesOf for a distributed enterprise', () => {
  it.each([
    ['PREFERRED_ENTERPRISE', 2024, [7.5, 16]],
    ['PREFERRED_ENTERPRISE', 2015, [9, 16]],
    ['PREFERRED_ENTERPRISE', 2013, [7, 12.5]],
    ['SPECIAL_PREFERRED_ENTERPRISE', 2024, [5, 8]],
    ['PREFERRED_TECHNOLOGY_ENTERPRISE', 2024, [7.5, 12]],
    ['SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE', 2024, [6]],
    ['PREFERRED_TECHNOLOGY_ENTERPRISE', 2016, []],
    ['APPROVED_ENTERPRISE', 2024, []],
  ] as const)('%s in %i has the rates %j', (type, year, expected) => {
    expect(statutoryTaxRatesOf(type, 'DISTRIBUTED', year)).toEqual(expected);
    // the single-rate function keeps "lowest" semantics
    expect(statutoryTaxRateOf(type, 'DISTRIBUTED', year)).toBe(expected[0] ?? null);
  });

  it('returns the single rate of a non-distributed area, as a list', () => {
    expect(statutoryTaxRatesOf('PREFERRED_ENTERPRISE', 'AREA_A', 2024)).toEqual([7.5]);
    expect(statutoryTaxRatesOf('PREFERRED_ENTERPRISE', 'OTHER', 2024)).toEqual([16]);
    expect(statutoryTaxRatesOf('PREFERRED_ENTERPRISE', null, 2024)).toEqual([16]);
    expect(statutoryTaxRatesOf('PREFERRED_ENTERPRISE', 'OTHER', 2010)).toEqual([]);
  });
});
