import { describe, expect, it } from 'vitest';
import {
  conversionRateGap,
  formatConversionRate,
  showRatesInverted,
} from '../conversion-info.js';

describe('conversionRateGap', () => {
  it('compares rates for the same pair', () => {
    expect(
      conversionRateGap({ from: 'USD', to: 'ILS', rate: 3.6 }, { from: 'USD', to: 'ILS', rate: 3.75 }),
    ).toBeCloseTo(-0.04, 10);
  });

  it('inverts an official rate quoted the other way', () => {
    expect(
      conversionRateGap({ from: 'USD', to: 'ILS', rate: 3.6 }, { from: 'ILS', to: 'USD', rate: 1 / 3.75 }),
    ).toBeCloseTo(-0.04, 10);
  });

  it('gives null for a missing rate or a different pair', () => {
    expect(conversionRateGap(null, { from: 'USD', to: 'ILS', rate: 3.75 })).toBeNull();
    expect(
      conversionRateGap({ from: 'EUR', to: 'ILS', rate: 4 }, { from: 'USD', to: 'ILS', rate: 3.75 }),
    ).toBeNull();
  });
});

describe('conversion rate display', () => {
  // buying EUR with ILS: both rates arrive as EUR per ILS
  const official = { from: 'ILS', to: 'EUR', rate: 0.25 } as const;
  const bank = { from: 'ILS', to: 'EUR', rate: 1 / 4.1 } as const;

  it('shows both rates per unit of the stronger currency', () => {
    const inverted = showRatesInverted(bank, official);
    expect(inverted).toBe(true);
    expect(formatConversionRate(official, inverted)).toBe('1 € = 4 ₪');
    expect(formatConversionRate(bank, inverted)).toBe('1 € = 4.1 ₪');
  });

  it('keeps a rate above one as it is', () => {
    const sold = { from: 'EUR', to: 'ILS', rate: 4 } as const;
    expect(showRatesInverted(null, sold)).toBe(false);
    expect(formatConversionRate(sold, false)).toBe('1 € = 4 ₪');
  });

  it('follows the official rate when the two straddle one', () => {
    const officialNearOne = { from: 'USD', to: 'EUR', rate: 1.001 } as const;
    const bankNearOne = { from: 'USD', to: 'EUR', rate: 0.999 } as const;
    expect(showRatesInverted(bankNearOne, officialNearOne)).toBe(false);
  });

  it('reports the bank giving fewer euros than the official rate as a negative gap', () => {
    expect(conversionRateGap(bank, official)).toBeCloseTo(4 / 4.1 - 1, 10);
  });
});
