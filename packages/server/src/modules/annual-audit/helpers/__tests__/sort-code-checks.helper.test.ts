import { describe, expect, it } from 'vitest';
import { splitSortCodeGaps, type SortCodeGapRow } from '../sort-code-checks.helper.js';

const row = (overrides: Partial<SortCodeGapRow>): SortCodeGapRow => ({
  id: 'entity-1',
  name: 'Supplier A',
  type: 'business',
  sort_code: null,
  irs_code: null,
  ...overrides,
});

describe('splitSortCodeGaps', () => {
  it('puts an account without a sort code in missingSortCode, whatever its IRS code', () => {
    const checks = splitSortCodeGaps([
      row({ id: 'a', name: 'Supplier A' }),
      row({ id: 'b', name: 'Supplier B', irs_code: 1000 }),
    ]);
    expect(checks.missingSortCode.map(entity => entity.id)).toEqual(['a', 'b']);
    expect(checks.missingIrsCode).toEqual([]);
  });

  it('puts an account with a sort code and no IRS code in missingIrsCode', () => {
    const checks = splitSortCodeGaps([row({ id: 'a', sort_code: 100 })]);
    expect(checks.missingSortCode).toEqual([]);
    expect(checks.missingIrsCode).toEqual([
      { id: 'a', name: 'Supplier A', kind: 'BUSINESS', sortCode: 100 },
    ]);
  });

  it('leaves out an account that has both codes', () => {
    expect(splitSortCodeGaps([row({ sort_code: 100, irs_code: 1000 })])).toEqual({
      missingSortCode: [],
      missingIrsCode: [],
    });
  });

  it('tells tax categories from businesses and keeps the order', () => {
    const checks = splitSortCodeGaps([
      row({ id: 'b', name: 'B', type: 'tax_category' }),
      row({ id: 'a', name: 'A', type: 'business' }),
    ]);
    expect(checks.missingSortCode.map(({ id, kind }) => [id, kind])).toEqual([
      ['b', 'TAX_CATEGORY'],
      ['a', 'BUSINESS'],
    ]);
  });
});
