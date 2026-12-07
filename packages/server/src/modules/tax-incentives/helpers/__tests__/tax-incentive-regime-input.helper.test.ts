import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  normalizeTaxIncentiveRegimeInput,
  translateTaxIncentiveWriteError,
  type RawTaxIncentiveRegimeInput,
} from '../tax-incentive-regime-input.helper.js';

const base: RawTaxIncentiveRegimeInput = {
  regime: 'PREFERRED_ENTERPRISE',
  isIndustrial: true,
  fromYear: 2020,
};

describe('normalizeTaxIncentiveRegimeInput', () => {
  it('fills the unset members with null', () => {
    expect(normalizeTaxIncentiveRegimeInput(base)).toEqual({
      regime: 'PREFERRED_ENTERPRISE',
      isIndustrial: true,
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
    });
  });

  it('keeps a full input, trimming the ruling reference', () => {
    expect(
      normalizeTaxIncentiveRegimeInput({
        ...base,
        developmentArea: 'AREA_A',
        toYear: 2020,
        electionYear: 2019,
        form908FiledOn: '2020-02-29',
        noticeDate: '2021-01-01',
        taxRulingReference: '  ruling 12/2020 ',
      }),
    ).toMatchObject({
      developmentArea: 'AREA_A',
      toYear: 2020,
      electionYear: 2019,
      form908FiledOn: '2020-02-29',
      noticeDate: '2021-01-01',
      taxRulingReference: 'ruling 12/2020',
    });
  });

  it('turns a blank ruling reference into null', () => {
    expect(normalizeTaxIncentiveRegimeInput({ ...base, taxRulingReference: '   ' }).taxRulingReference).toBeNull();
  });

  it.each([
    [{ fromYear: 1958 }, /fromYear/],
    [{ fromYear: 2101 }, /fromYear/],
    [{ fromYear: 2020.5 }, /fromYear/],
    [{ toYear: 2019 }, /toYear \(2019\) cannot be before fromYear \(2020\)/],
    [{ toYear: 2200 }, /toYear/],
    [{ electionYear: 1900 }, /electionYear/],
    [{ regime: 'BENEFITED_ENTERPRISE', electionYear: 2019 }, /within its years/],
    [{ regime: 'BENEFITED_ENTERPRISE', toYear: 2022, electionYear: 2023 }, /within its years/],
    [{ form908FiledOn: '2021-02-30' }, /form908FiledOn/],
    [{ noticeDate: '31/12/2021' }, /noticeDate/],
    [{ taxRulingReference: 'x'.repeat(501) }, /taxRulingReference/],
  ] as Array<[Partial<RawTaxIncentiveRegimeInput>, RegExp]>)('rejects %j', (patch, message) => {
    try {
      normalizeTaxIncentiveRegimeInput({ ...base, ...patch } as RawTaxIncentiveRegimeInput);
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(GraphQLError);
      expect((error as GraphQLError).message).toMatch(message);
      expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    }
  });

  it('accepts a benefited enterprise election year within its years, and any year for other regimes', () => {
    expect(
      normalizeTaxIncentiveRegimeInput({ ...base, regime: 'BENEFITED_ENTERPRISE', electionYear: 2020 })
        .electionYear,
    ).toBe(2020);
    expect(
      normalizeTaxIncentiveRegimeInput({ ...base, regime: 'BENEFITED_ENTERPRISE', toYear: 2022, electionYear: 2022 })
        .electionYear,
    ).toBe(2022);
    expect(normalizeTaxIncentiveRegimeInput({ ...base, electionYear: 2019 }).electionYear).toBe(2019);
  });

  it('accepts toYear equal to fromYear', () => {
    expect(normalizeTaxIncentiveRegimeInput({ ...base, toYear: 2020 }).toYear).toBe(2020);
  });
});

describe('normalizeTaxIncentiveRegimeInput, form 973 fields', () => {
  const distributed: RawTaxIncentiveRegimeInput = {
    ...base,
    developmentArea: 'DISTRIBUTED',
    areaAShare: 40,
  };
  const received: RawTaxIncentiveRegimeInput = {
    ...base,
    approvalStatus: 'RECEIVED',
    approvalAuthority: 'TAX_AUTHORITY',
    approvalDate: '2021-06-30',
  };

  describe('areaAShare', () => {
    it('keeps the share of a distributed enterprise', () => {
      expect(normalizeTaxIncentiveRegimeInput(distributed)).toMatchObject({
        developmentArea: 'DISTRIBUTED',
        areaAShare: 40,
      });
    });

    it.each([0, 100, 12.5])('accepts %s', share => {
      expect(
        normalizeTaxIncentiveRegimeInput({ ...distributed, areaAShare: share }).areaAShare,
      ).toBe(share);
    });

    it('rounds to the two decimals the column keeps', () => {
      expect(
        normalizeTaxIncentiveRegimeInput({ ...distributed, areaAShare: 33.3333 }).areaAShare,
      ).toBe(33.33);
    });

    it('is required for a distributed enterprise', () => {
      expect(() =>
        normalizeTaxIncentiveRegimeInput({ ...distributed, areaAShare: null }),
      ).toThrow(/areaAShare is required when developmentArea is DISTRIBUTED/);
      expect(() => {
        const { areaAShare: _omitted, ...withoutShare } = distributed;
        normalizeTaxIncentiveRegimeInput(withoutShare);
      }).toThrow(/areaAShare is required/);
    });

    it.each([-0.01, 100.01, Number.NaN, Number.POSITIVE_INFINITY])('rejects %s', share => {
      expect(() =>
        normalizeTaxIncentiveRegimeInput({ ...distributed, areaAShare: share }),
      ).toThrow(/between 0 and 100/);
    });

    it.each(['AREA_A', 'OTHER', null] as const)(
      'is rejected for the area %s, where it means nothing',
      area => {
        expect(() =>
          normalizeTaxIncentiveRegimeInput({ ...base, developmentArea: area, areaAShare: 40 }),
        ).toThrow(/areaAShare is only accepted when developmentArea is DISTRIBUTED/);
      },
    );

    it('fails with BAD_USER_INPUT', () => {
      try {
        normalizeTaxIncentiveRegimeInput({ ...distributed, areaAShare: null });
        expect.unreachable();
      } catch (error) {
        expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
      }
    });
  });

  describe('approval', () => {
    it('keeps a received approval with its authority and date', () => {
      expect(normalizeTaxIncentiveRegimeInput(received)).toMatchObject({
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'TAX_AUTHORITY',
        approvalDate: '2021-06-30',
      });
    });

    it('accepts a received approval without its authority or date yet', () => {
      expect(
        normalizeTaxIncentiveRegimeInput({ ...base, approvalStatus: 'RECEIVED' }),
      ).toMatchObject({ approvalStatus: 'RECEIVED', approvalAuthority: null, approvalDate: null });
    });

    it.each(['REQUESTED', 'NONE'] as const)('accepts %s without details', status => {
      expect(normalizeTaxIncentiveRegimeInput({ ...base, approvalStatus: status })).toMatchObject({
        approvalStatus: status,
        approvalAuthority: null,
        approvalDate: null,
      });
    });

    it.each(['TAX_AUTHORITY', 'INVESTMENT_AUTHORITY', 'INNOVATION_AUTHORITY', 'MANAGERS_APPROVAL'] as const)(
      'accepts the authority %s',
      authority => {
        expect(
          normalizeTaxIncentiveRegimeInput({ ...received, approvalAuthority: authority })
            .approvalAuthority,
        ).toBe(authority);
      },
    );

    it.each([
      [{ approvalStatus: 'REQUESTED', approvalAuthority: 'TAX_AUTHORITY' }],
      [{ approvalStatus: 'NONE', approvalDate: '2021-06-30' }],
      [{ approvalStatus: null, approvalAuthority: 'MANAGERS_APPROVAL' }],
      [{ approvalAuthority: 'MANAGERS_APPROVAL' }],
      [{ approvalDate: '2021-06-30' }],
    ] as Array<[Partial<RawTaxIncentiveRegimeInput>]>)(
      'rejects authority or date without a received approval: %j',
      overrides => {
        expect(() => normalizeTaxIncentiveRegimeInput({ ...base, ...overrides })).toThrow(
          /only accepted when approvalStatus is RECEIVED/,
        );
      },
    );

    it('rejects an invalid approval date', () => {
      expect(() =>
        normalizeTaxIncentiveRegimeInput({ ...received, approvalDate: '2021-02-30' }),
      ).toThrow(/approvalDate must be a date/);
    });
  });
});

describe('translateTaxIncentiveWriteError', () => {
  it('translates an exclusion violation into a user error', () => {
    const error = translateTaxIncentiveWriteError({ code: '23P01' }, 'owner-1');
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    expect((error as GraphQLError).message).toMatch(/cannot overlap/);
  });

  it('translates a missing privilege into FORBIDDEN', () => {
    const error = translateTaxIncentiveWriteError({ code: '42501' }, 'owner-1');
    expect((error as GraphQLError).extensions.code).toBe('FORBIDDEN');
  });

  it('rethrows anything else as is', () => {
    const original = new Error('boom');
    expect(translateTaxIncentiveWriteError(original, 'owner-1')).toBe(original);
  });
});
