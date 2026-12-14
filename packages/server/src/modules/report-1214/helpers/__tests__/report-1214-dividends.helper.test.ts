import { describe, expect, it } from 'vitest';
import { summarizeDividends, type Report1214DividendRow } from '../report-1214-dividends.helper.js';

const OWNER = 'owner-1';

function row(overrides: Partial<Report1214DividendRow> = {}): Report1214DividendRow {
  return {
    owner_id: OWNER,
    date: '2024-03-01',
    amount: '-1000',
    withholding_tax_percentage_override: null,
    ...overrides,
  };
}

describe('summarizeDividends', () => {
  it('sums one distribution to several shareholders on one date', () => {
    expect(summarizeDividends([row(), row({ amount: '-3000' })], OWNER, 2024)).toEqual({
      distributions: 1,
      gross: 4000,
      withheld: 800,
    });
  });

  it('counts each distribution date, and applies a withholding override', () => {
    expect(
      summarizeDividends(
        [
          row(),
          row({ date: '2024-11-15', amount: 500, withholding_tax_percentage_override: '0.3' }),
        ],
        OWNER,
        2024,
      ),
    ).toEqual({ distributions: 2, gross: 1500, withheld: 200 + 150 });
  });

  it('reads only the owner and the year', () => {
    expect(
      summarizeDividends(
        [row({ owner_id: 'owner-2' }), row({ date: '2023-12-31' }), row({ date: '2025-01-01' })],
        OWNER,
        2024,
      ),
    ).toBeNull();
  });

  it('ignores records without an amount, and returns null for none', () => {
    expect(summarizeDividends([row({ amount: '0' })], OWNER, 2024)).toBeNull();
    expect(summarizeDividends([], OWNER, 2024)).toBeNull();
  });
});
