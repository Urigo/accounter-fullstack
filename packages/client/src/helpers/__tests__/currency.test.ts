import { describe, expect, it } from 'vitest';
import { Currency } from '../../gql/graphql.js';
import { getCurrencyFormatter } from '../currency.js';

describe('getCurrencyFormatter', () => {
  it('writes a crypto amount with two decimals, the sign before the symbol', () => {
    expect(getCurrencyFormatter(Currency.Usdc).format(-1234.5)).toBe('-USDC 1,234.50');
  });

  // The labels of a chart's axis. Asking for fewer than two decimals used to throw for crypto.
  it.each([
    [Currency.Usdc, 'USDC 1.2K', 'USDC 800'],
    [Currency.Usd, '$1.2K', '$800'],
  ])('writes a compact amount in %s', (currency, thousands, hundreds) => {
    const compact = getCurrencyFormatter(currency, {
      notation: 'compact',
      maximumFractionDigits: 1,
    });
    expect(compact.format(1200)).toBe(thousands);
    expect(compact.format(800)).toBe(hundreds);
  });
});
