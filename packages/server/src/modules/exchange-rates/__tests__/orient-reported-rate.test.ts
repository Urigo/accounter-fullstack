import { describe, expect, it } from 'vitest';
import { orientReportedRate } from '../helpers/exchange.helper.js';

describe('orientReportedRate', () => {
  it('inverts a rate quoted per unit of the currency bought', () => {
    // 410 ILS sold for 100 EUR; the bank reports 4.1 (ILS per EUR)
    expect(orientReportedRate(4.1, -410, 100)).toBeCloseTo(1 / 4.1, 12);
  });

  it('keeps a rate quoted per unit of the currency sold', () => {
    // 100 EUR sold for 410 ILS; the bank reports the same 4.1
    expect(orientReportedRate(4.1, -100, 410)).toBe(4.1);
  });

  it('is not thrown off by a fee taken out of the amount bought', () => {
    expect(orientReportedRate(4.1, -410, 97)).toBeCloseTo(1 / 4.1, 12);
  });

  it('keeps the reported rate when the amounts cannot tell', () => {
    expect(orientReportedRate(4.1, 0, 100)).toBe(4.1);
    expect(orientReportedRate(4.1, -410, 0)).toBe(4.1);
    expect(orientReportedRate(4.1, Number.NaN, 100)).toBe(4.1);
  });
});
