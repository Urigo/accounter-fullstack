import { describe, expect, it } from 'vitest';
import {
  assetKindLabel,
  assetToFormState,
  EMPTY_ASSET_FORM,
  formStateToInput,
  type BenefitedIntangibleAssetFormState,
} from '../benefited-intangible-asset-form.js';

const valid: BenefitedIntangibleAssetFormState = {
  ...EMPTY_ASSET_FORM,
  description: 'Example platform',
  developmentStartDate: '2019-06-01',
  fromYear: '2022',
};

describe('formStateToInput', () => {
  it('turns empty optional fields into null and an empty opening balance into zero', () => {
    expect(formStateToInput(valid)).toEqual({
      input: {
        kind: 'SOFTWARE',
        description: 'Example platform',
        developmentStartDate: '2019-06-01',
        fromYear: 2022,
        toYear: null,
        productGroup: null,
        openingQualifyingRd: 0,
        openingTotalRd: 0,
        openingAsOfYear: null,
      },
    });
  });

  it('parses a full form, trimming text and accepting thousands separators', () => {
    expect(
      formStateToInput({
        kind: 'PATENT',
        description: '  Example patent ',
        developmentStartDate: '2018-01-31',
        fromYear: ' 2021 ',
        toYear: '2024',
        productGroup: ' Platform ',
        openingQualifyingRd: '800,000.5',
        openingTotalRd: '1,000,000',
        openingAsOfYear: '2020',
      }),
    ).toEqual({
      input: {
        kind: 'PATENT',
        description: 'Example patent',
        developmentStartDate: '2018-01-31',
        fromYear: 2021,
        toYear: 2024,
        productGroup: 'Platform',
        openingQualifyingRd: 800_000.5,
        openingTotalRd: 1_000_000,
        openingAsOfYear: 2020,
      },
    });
  });

  it.each([
    [{ description: '  ' }, 'Describe the asset'],
    [{ developmentStartDate: '' }, 'Enter the date the development started'],
    [{ fromYear: '22' }, 'Enter the first year as four digits'],
    [{ toYear: '20x4' }, 'Enter the last year as four digits, or leave it empty'],
    [{ toYear: '2021' }, 'The last year cannot be before the first year'],
    [
      { openingTotalRd: '1.234', openingAsOfYear: '2021' },
      'Enter the total R&D amount as a number up to 9999999999999.99, with up to two decimals',
    ],
    [
      { openingTotalRd: '10000000000000', openingAsOfYear: '2021' },
      'Enter the total R&D amount as a number up to 9999999999999.99, with up to two decimals',
    ],
    [
      { openingQualifyingRd: 'abc' },
      'Enter the qualifying R&D amount as a number up to 9999999999999.99, with up to two decimals',
    ],
    [
      { openingTotalRd: '5', openingAsOfYear: '2018' },
      'The opening balance year cannot be before the year development started (2019)',
    ],
    [
      { openingQualifyingRd: '6', openingTotalRd: '5', openingAsOfYear: '2021' },
      'The qualifying R&D amount cannot exceed the total',
    ],
    [{ openingTotalRd: '5' }, 'Enter the year the opening balance is as of'],
    [
      { openingAsOfYear: '21' },
      'Enter the opening balance year as four digits, or leave it empty',
    ],
  ])('rejects %j', (change, error) => {
    expect(formStateToInput({ ...valid, ...change })).toEqual({ error });
  });
});

describe('assetToFormState', () => {
  it('round-trips a stored asset through the form', () => {
    const stored = {
      kind: 'OTHER_KNOWHOW' as const,
      description: 'Example know-how',
      developmentStartDate: '2017-03-04',
      fromYear: 2022,
      toYear: 2025,
      productGroup: 'Platform',
      openingQualifyingRd: 10.5,
      openingTotalRd: 20,
      openingAsOfYear: 2021,
    };
    const parsed = formStateToInput(assetToFormState(stored));
    expect(parsed).toEqual({ input: stored });
  });

  it('shows missing optional values as empty text', () => {
    expect(
      assetToFormState({
        kind: 'SOFTWARE',
        description: 'Example platform',
        developmentStartDate: '2019-06-01',
        fromYear: 2022,
        toYear: null,
        productGroup: null,
        openingQualifyingRd: 0,
        openingTotalRd: 0,
        openingAsOfYear: null,
      }),
    ).toEqual(valid);
  });
});

describe('assetKindLabel', () => {
  it('names a kind in English and Hebrew', () => {
    expect(assetKindLabel('PATENT')).toBe('Patent (זכות לפי חוק הפטנטים)');
    expect(assetKindLabel('PLANT_BREEDERS_RIGHT')).toBe("Plant breeder's right (זכות לפי חוק זכות מטפחים)");
  });
});
