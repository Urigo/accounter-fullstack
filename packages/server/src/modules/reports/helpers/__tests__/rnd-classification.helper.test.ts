import { describe, expect, it } from 'vitest';
import {
  isResearchAndDevelopmentSortCode,
  RESEARCH_AND_DEVELOPMENT_SORT_CODES,
} from '../profit-and-loss.helper.js';
import { RndExpenseType, rndTaxCategoryType } from '../rnd-classification.helper.js';

describe('rndTaxCategoryType', () => {
  it.each([
    [920, RndExpenseType.DevOps],
    [922, RndExpenseType.DevOps],
    [923, RndExpenseType.DevOps],
    [924, RndExpenseType.DevOps],
    [925, RndExpenseType.DevOps],
    [921, RndExpenseType.RndTrips],
    [930, RndExpenseType.Salaries],
    [931, RndExpenseType.Salaries],
  ])('classifies sort code %s', (sortCode, expected) => {
    expect(rndTaxCategoryType(sortCode)).toBe(expected);
  });

  it.each([null, undefined, 0, 919, 926, 932, 940, 800])('does not classify %s', sortCode => {
    expect(rndTaxCategoryType(sortCode)).toBeNull();
    expect(isResearchAndDevelopmentSortCode(sortCode)).toBe(false);
  });

  it('classifies exactly the sort codes of the profit and loss R&D line', () => {
    const classified = Array.from({ length: 200 }, (_, index) => 850 + index).filter(
      sortCode => rndTaxCategoryType(sortCode) !== null,
    );
    expect(classified).toEqual([...RESEARCH_AND_DEVELOPMENT_SORT_CODES]);
  });
});
