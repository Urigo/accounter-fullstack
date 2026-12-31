import { describe, expect, it } from 'vitest';
import { formatSwiftAmount, readSwiftValueDateAndAmount } from '../swift-amounts.js';

describe('formatSwiftAmount', () => {
  it.each([
    ['USD5000,', 'USD 5,000.00'],
    ['USD5000,00', 'USD 5,000.00'],
    ['EUR1234567,5', 'EUR 1,234,567.50'],
    ['JPY300', 'JPY 300.00'],
    ['see field 72', 'see field 72'],
  ])('%s', (value, expected) => {
    expect(formatSwiftAmount(value)).toBe(expected);
  });
});

describe('readSwiftValueDateAndAmount', () => {
  it('splits the date from the amount', () => {
    expect(readSwiftValueDateAndAmount('240115USD4980,00')).toEqual({
      valueDate: '2024-01-15',
      amount: 'USD 4,980.00',
    });
  });

  it('keeps text of another shape whole', () => {
    expect(readSwiftValueDateAndAmount('USD4980 on receipt')).toEqual({
      valueDate: null,
      amount: 'USD4980 on receipt',
    });
  });
});
