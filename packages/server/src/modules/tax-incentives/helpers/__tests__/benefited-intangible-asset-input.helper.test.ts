import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  normalizeBenefitedIntangibleAssetInput,
  translateBenefitedIntangibleAssetWriteError,
  type RawBenefitedIntangibleAssetInput,
} from '../benefited-intangible-asset-input.helper.js';
import { mapBenefitedIntangibleAssetRow } from '../benefited-intangible-asset-row.helper.js';

const base: RawBenefitedIntangibleAssetInput = {
  kind: 'SOFTWARE',
  description: 'Inventory system',
  developmentStartDate: '2019-06-01',
  fromYear: 2022,
};

describe('normalizeBenefitedIntangibleAssetInput', () => {
  it('fills the unset members: no end year, no group, no opening balance', () => {
    expect(normalizeBenefitedIntangibleAssetInput(base)).toEqual({
      kind: 'SOFTWARE',
      description: 'Inventory system',
      developmentStartDate: '2019-06-01',
      fromYear: 2022,
      toYear: null,
      productGroup: null,
      openingQualifyingRd: 0,
      openingTotalRd: 0,
      openingAsOfYear: null,
    });
  });

  it('keeps a full input, trimming the texts and rounding the amounts to agorot', () => {
    expect(
      normalizeBenefitedIntangibleAssetInput({
        ...base,
        kind: 'PATENT',
        description: '  Patent 1  ',
        toYear: 2024,
        productGroup: '  Platform ',
        openingQualifyingRd: 800_000.456,
        openingTotalRd: 1_000_000,
        openingAsOfYear: 2021,
      }),
    ).toEqual({
      kind: 'PATENT',
      description: 'Patent 1',
      developmentStartDate: '2019-06-01',
      fromYear: 2022,
      toYear: 2024,
      productGroup: 'Platform',
      openingQualifyingRd: 800_000.46,
      openingTotalRd: 1_000_000,
      openingAsOfYear: 2021,
    });
  });

  it('accepts an opening balance as of the year development started, and the largest amount', () => {
    expect(
      normalizeBenefitedIntangibleAssetInput({
        ...base,
        openingTotalRd: 9_999_999_999_999.99,
        openingAsOfYear: 2019,
      }),
    ).toMatchObject({ openingTotalRd: 9_999_999_999_999.99, openingAsOfYear: 2019 });
  });

  it('turns a blank product group into null', () => {
    expect(normalizeBenefitedIntangibleAssetInput({ ...base, productGroup: '   ' }).productGroup).toBeNull();
  });

  it('accepts a year range of one year, equal opening amounts and a zero balance with a year', () => {
    expect(
      normalizeBenefitedIntangibleAssetInput({
        ...base,
        toYear: 2022,
        openingQualifyingRd: 5,
        openingTotalRd: 5,
        openingAsOfYear: 2021,
      }),
    ).toMatchObject({ toYear: 2022, openingQualifyingRd: 5, openingTotalRd: 5 });
    expect(
      normalizeBenefitedIntangibleAssetInput({ ...base, openingAsOfYear: 2021 }),
    ).toMatchObject({ openingTotalRd: 0, openingAsOfYear: 2021 });
  });

  it.each([
    [{ description: '   ' }, /description cannot be empty/],
    [{ description: 'x'.repeat(1001) }, /at most 1000/],
    [{ productGroup: 'x'.repeat(201) }, /at most 200/],
    [{ developmentStartDate: '2019-02-30' }, /developmentStartDate/],
    [{ developmentStartDate: '01/06/2019' }, /developmentStartDate/],
    [{ fromYear: 1958 }, /fromYear/],
    [{ fromYear: 2101 }, /fromYear/],
    [{ toYear: 2021 }, /toYear \(2021\) cannot be before fromYear \(2022\)/],
    [{ toYear: 2101 }, /toYear/],
    [{ openingTotalRd: -1 }, /openingTotalRd/],
    [{ openingQualifyingRd: -1, openingTotalRd: 5, openingAsOfYear: 2021 }, /openingQualifyingRd/],
    [{ openingQualifyingRd: Number.NaN }, /openingQualifyingRd/],
    [
      { openingQualifyingRd: 6, openingTotalRd: 5, openingAsOfYear: 2021 },
      /openingQualifyingRd \(6\) cannot exceed openingTotalRd \(5\)/,
    ],
    [{ openingTotalRd: 5 }, /openingAsOfYear is required/],
    [{ openingAsOfYear: 1900 }, /openingAsOfYear/],
    [
      { openingTotalRd: 5, openingAsOfYear: 2018 },
      /openingAsOfYear \(2018\) cannot be before the year development started \(2019\)/,
    ],
    [{ openingTotalRd: 10_000_000_000_000 }, /openingTotalRd cannot exceed 9999999999999.99/],
    [
      { openingQualifyingRd: 1e15, openingTotalRd: 1e15, openingAsOfYear: 2021 },
      /openingQualifyingRd cannot exceed/,
    ],
  ])('rejects the invalid input %j', (extra, message) => {
    // the date cases are not valid TimelessDate text on purpose
    const run = () =>
      normalizeBenefitedIntangibleAssetInput({
        ...base,
        ...extra,
      } as RawBenefitedIntangibleAssetInput);
    expect(run).toThrow(message);
    try {
      run();
    } catch (error) {
      expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    }
  });
});

describe('translateBenefitedIntangibleAssetWriteError', () => {
  it('turns a check violation into a user error', () => {
    const translated = translateBenefitedIntangibleAssetWriteError({ code: '23514' }, 'owner');
    expect(translated).toBeInstanceOf(GraphQLError);
    expect((translated as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
  });

  it('turns an insufficient privilege into FORBIDDEN naming the owner and the tax incentives', () => {
    const translated = translateBenefitedIntangibleAssetWriteError({ code: '42501' }, 'owner-1');
    expect((translated as GraphQLError).extensions.code).toBe('FORBIDDEN');
    expect((translated as GraphQLError).message).toContain('tax incentives');
    expect((translated as GraphQLError).message).toContain('owner-1');
  });

  it('rethrows anything else as is', () => {
    const error = new Error('boom');
    expect(translateBenefitedIntangibleAssetWriteError(error, 'owner')).toBe(error);
  });
});

describe('mapBenefitedIntangibleAssetRow', () => {
  it('reads the numeric columns as numbers', () => {
    const created = new Date('2026-01-01T00:00:00Z');
    expect(
      mapBenefitedIntangibleAssetRow({
        id: 'asset-1',
        owner_id: 'owner-1',
        kind: 'OTHER_KNOWHOW',
        description: 'Know-how',
        development_start_date: '2019-06-01',
        from_year: 2022,
        to_year: null,
        product_group: null,
        opening_qualifying_rd: '800000.50',
        opening_total_rd: '1000000.00',
        opening_as_of_year: 2021,
        created_at: created,
        updated_at: created,
      }),
    ).toEqual({
      id: 'asset-1',
      ownerId: 'owner-1',
      kind: 'OTHER_KNOWHOW',
      description: 'Know-how',
      developmentStartDate: '2019-06-01',
      fromYear: 2022,
      toYear: null,
      productGroup: null,
      openingQualifyingRd: 800_000.5,
      openingTotalRd: 1_000_000,
      openingAsOfYear: 2021,
    });
  });
});
