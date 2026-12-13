import { describe, expect, it } from 'vitest';
import { conversionRateGap } from '../conversion-info.js';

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
