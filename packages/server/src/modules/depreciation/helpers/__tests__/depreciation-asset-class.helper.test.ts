import { describe, expect, it } from 'vitest';
import { BALANCE_SHEET_CODE_NAMES } from '@accounter/shaam6111-generator';
import {
  FORM_6111_CODES_BY_ASSET_CLASS,
  form6111CodesOfAssetClass,
} from '../depreciation-asset-class.helper.js';

describe('form6111CodesOfAssetClass', () => {
  it('gives a fixed asset class its cost line and its accumulated depreciation line', () => {
    expect(form6111CodesOfAssetClass('COMPUTERS')).toEqual({
      cost: 8050,
      accumulatedDepreciation: 8150,
    });
    expect(form6111CodesOfAssetClass('OTHER_FIXED')).toEqual({
      cost: 8090,
      accumulatedDepreciation: 8190,
    });
  });

  it('gives an intangible class its line only: Form 6111 reports it net', () => {
    expect(form6111CodesOfAssetClass('GOODWILL')).toEqual({
      cost: 8610,
      accumulatedDepreciation: null,
    });
  });

  it('gives a category without a class no codes', () => {
    expect(form6111CodesOfAssetClass(null)).toEqual({ cost: null, accumulatedDepreciation: null });
  });

  it('uses only lines Form 6111 has, each once', () => {
    const codes = Object.values(FORM_6111_CODES_BY_ASSET_CLASS).flatMap(pair =>
      [pair.cost, pair.accumulatedDepreciation].filter(code => code !== null),
    );
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) {
      expect(BALANCE_SHEET_CODE_NAMES).toHaveProperty(String(code));
    }
  });

  it('pairs each cost line with the accumulated depreciation line of the same group', () => {
    const names: Record<number, string> = BALANCE_SHEET_CODE_NAMES;
    for (const { cost, accumulatedDepreciation } of Object.values(FORM_6111_CODES_BY_ASSET_CLASS)) {
      if (cost !== null && accumulatedDepreciation !== null) {
        expect(accumulatedDepreciation - cost).toBe(100);
        expect(names[accumulatedDepreciation]).toMatch(/^פחת שנצבר/);
      }
    }
  });
});
