import { describe, expect, it } from 'vitest';
import { Currency } from '../../../gql/schema-types.js';
import { formatDates, formatTotals } from '../labels.js';

describe('formatTotals', () => {
  it('sums each currency by itself, and keeps an amount on one line', () => {
    expect(
      formatTotals([
        { raw: 100, currency: Currency.Eur },
        { raw: 30, currency: Currency.Usd },
        { raw: 24.4, currency: Currency.Eur },
      ]),
    ).toBe('€\u00A0124.40 + $\u00A030.00');
  });

  it('is empty for no expenses', () => {
    expect(formatTotals([])).toBe('');
  });
});

describe('formatDates', () => {
  it('writes a range, or the one date there is', () => {
    expect(formatDates('2026-05-01', '2026-05-05')).toBe('01/05/26 – 05/05/26');
    expect(formatDates('2026-05-01', null)).toBe('01/05/26');
    expect(formatDates(null, null)).toBe('');
  });
});
