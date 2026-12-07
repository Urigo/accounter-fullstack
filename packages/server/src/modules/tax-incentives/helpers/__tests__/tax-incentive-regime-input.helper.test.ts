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
      fromYear: 2020,
      toYear: null,
      electionYear: null,
      form908FiledOn: null,
      noticeDate: null,
      taxRulingReference: null,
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
