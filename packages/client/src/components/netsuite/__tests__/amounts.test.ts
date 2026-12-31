import { describe, expect, it } from 'vitest';
import { formatNetSuiteAmount, formatNetSuiteTotals, sumByCurrency } from '../amounts.js';

describe('formatNetSuiteAmount', () => {
  it('writes an amount the way the rest of the app does', () => {
    expect(formatNetSuiteAmount(1872, 'ILS')).toBe('₪ 1,872.00');
    expect(formatNetSuiteAmount(-520.5, 'USD')).toBe('$ -520.50');
  });

  it('shows the code of a currency that Accounter does not keep', () => {
    expect(formatNetSuiteAmount(99.9, 'CHF')).toBe('CHF 99.90');
  });

  it('shows the number alone when NetSuite gives no currency', () => {
    expect(formatNetSuiteAmount(5, null)).toBe('5.00');
    expect(formatNetSuiteAmount(5, '')).toBe('5.00');
  });
});

describe('the sums of several amounts', () => {
  const amounts = [
    { amount: 0.1, currency: 'ILS' },
    { amount: 30, currency: 'USD' },
    { amount: 0.2, currency: 'ILS' },
  ];

  it('are one for each currency, to the cent', () => {
    expect(sumByCurrency(amounts)).toEqual([
      { currency: 'ILS', amount: 0.3 },
      { currency: 'USD', amount: 30 },
    ]);
    // a line does not break between a currency and its amount
    expect(formatNetSuiteTotals(amounts)).toBe('₪\u00A00.30 + $\u00A030.00');
  });

  it('are nothing for no amounts', () => {
    expect(formatNetSuiteTotals([])).toBe('');
  });
});
