import { describe, expect, it } from 'vitest';
import {
  lockedDepreciationCategoryAccountMessage,
  resolveAccumulatedDepreciationAccountId,
  splitAccumulatedDepreciationCredits,
  type DepreciationCategoryAccountRow,
} from '../depreciation-category-accounts.helper.js';

/* All categories, accounts and amounts are made up. */

const ONE_ACCOUNT = 'accumulated';

const row = (
  categoryId: string,
  effectiveFromYear: number,
  accountId: string | null,
): DepreciationCategoryAccountRow => ({
  category_id: categoryId,
  effective_from_year: effectiveFromYear,
  accumulated_depreciation_tax_category_id: accountId,
});

describe('resolveAccumulatedDepreciationAccountId', () => {
  const rows = [
    row('computers', 2027, 'computers-new'),
    row('computers', 2025, 'computers'),
    row('vehicles', 2025, 'vehicles'),
    row('vehicles', 2026, null),
  ];
  const resolve = (categoryId: string, year: number) =>
    resolveAccumulatedDepreciationAccountId(rows, categoryId, year, ONE_ACCOUNT);

  it("takes the business's one account when there are no rows", () => {
    expect(resolveAccumulatedDepreciationAccountId([], 'computers', 2025, ONE_ACCOUNT)).toBe(
      ONE_ACCOUNT,
    );
  });

  it('takes the one account before the first year of the category', () => {
    expect(resolve('computers', 2024)).toBe(ONE_ACCOUNT);
  });

  it('takes the row with the latest first year that is not after the year', () => {
    expect(resolve('computers', 2025)).toBe('computers');
    expect(resolve('computers', 2026)).toBe('computers');
    expect(resolve('computers', 2027)).toBe('computers-new');
    expect(resolve('computers', 2040)).toBe('computers-new');
  });

  it('goes back to the one account from the year of a row without an account', () => {
    expect(resolve('vehicles', 2025)).toBe('vehicles');
    expect(resolve('vehicles', 2026)).toBe(ONE_ACCOUNT);
  });

  it('takes the one account for a category with no rows', () => {
    expect(resolve('furniture', 2026)).toBe(ONE_ACCOUNT);
  });
});

describe('splitAccumulatedDepreciationCredits', () => {
  it('books nothing when nothing was depreciated', () => {
    expect(splitAccumulatedDepreciationCredits([], 0)).toEqual([]);
    expect(splitAccumulatedDepreciationCredits([{ accountId: 'a', amount: 0 }], 0)).toEqual([]);
  });

  it('gives a single account the total as it is, not rounded', () => {
    expect(
      splitAccumulatedDepreciationCredits(
        [
          { accountId: ONE_ACCOUNT, amount: 100.004 },
          { accountId: ONE_ACCOUNT, amount: 50.003 },
        ],
        150.007,
      ),
    ).toEqual([{ accountId: ONE_ACCOUNT, amount: 150.007 }]);
  });

  it('adds up the categories of each account, ordered by account', () => {
    expect(
      splitAccumulatedDepreciationCredits(
        [
          { accountId: 'b', amount: 300 },
          { accountId: 'a', amount: 1000 },
          { accountId: 'b', amount: 200 },
        ],
        1500,
      ),
    ).toEqual([
      { accountId: 'a', amount: 1000 },
      { accountId: 'b', amount: 500 },
    ]);
  });

  it('gives the agorot that rounding leaves short to the largest credit', () => {
    // each rounds to 33.33, 99.99 in all, an agora short of the 100.00 the total rounds to
    const credits = splitAccumulatedDepreciationCredits(
      [
        { accountId: 'a', amount: 33.334 },
        { accountId: 'b', amount: 33.334 },
        { accountId: 'c', amount: 33.334 },
      ],
      100.002,
    );

    // equal credits: the first by account id takes it
    expect(credits).toEqual([
      { accountId: 'a', amount: 33.34 },
      { accountId: 'b', amount: 33.33 },
      { accountId: 'c', amount: 33.33 },
    ]);
    expect(Math.round(credits.reduce((sum, credit) => sum + credit.amount, 0) * 100)).toBe(10_000);
  });

  it('takes agorot off the largest credit when rounding leaves too many', () => {
    // 10.006 and 90.006 round up to 100.02 in all, an agora over the 100.01 the total rounds to
    const credits = splitAccumulatedDepreciationCredits(
      [
        { accountId: 'small', amount: 10.006 },
        { accountId: 'large', amount: 90.006 },
      ],
      100.012,
    );

    expect(credits).toEqual([
      { accountId: 'large', amount: 90 },
      { accountId: 'small', amount: 10.01 },
    ]);
  });
});

describe('lockedDepreciationCategoryAccountMessage', () => {
  it('allows any year while the ledger is not locked', () => {
    expect(lockedDepreciationCategoryAccountMessage(2020, null)).toBeNull();
  });

  it('allows a year that starts after the lock date', () => {
    expect(lockedDepreciationCategoryAccountMessage(2025, '2024-12-31')).toBeNull();
  });

  it('refuses a year the lock reaches, naming the lock date and the first year that can be used', () => {
    expect(lockedDepreciationCategoryAccountMessage(2024, '2024-12-31')).toBe(
      'The ledger is locked until 2024-12-31, so the accumulated depreciation account of a depreciation category cannot change from 2024. Start it from 2025 or later, or reopen the ledger first.',
    );
    // locked on 1 January: that year's first day is already closed
    expect(lockedDepreciationCategoryAccountMessage(2025, '2025-01-01')).toContain(
      'Start it from 2026 or later',
    );
  });
});
