import { describe, expect, it } from 'vitest';
import {
  formatAmount,
  formatBankDate,
  formatDuration,
  formatMoment,
  joinWords,
  plural,
} from '../lib/format.js';

describe('formatBankDate', () => {
  it.each([
    '2026-12-28',
    '20261228',
    '28/12/2026',
    '28/12/26',
    '2026-12-28T00:00:00',
    ' 2026-12-28 ',
  ])('reads the date a bank writes as %j', raw => {
    expect(formatBankDate(raw)).toBe('28 Dec 2026');
  });

  it.each(['', 'soon', '20261340', '12.28.2026'])('shows %j as it came', raw => {
    expect(formatBankDate(raw)).toBe(raw);
  });
});

describe('formatAmount', () => {
  it.each([
    ['1234.5', '1,234.50'],
    ['-12', '-12.00'],
    ['0', '0.00'],
    ['1234567.891', '1,234,567.891'],
    ['99.9 USD', '99.90 USD'],
    // Not a plain number: nothing is guessed about it.
    ['1,234.50', '1,234.50'],
    ['12 of 30', '12 of 30'],
    ['', ''],
  ])('shows %j as %j', (raw, shown) => {
    expect(formatAmount(raw)).toBe(shown);
  });
});

describe('formatMoment', () => {
  const now = new Date(2026, 0, 2, 12);

  it.each([
    [new Date(2026, 0, 2, 9, 5), 'today, 09:05'],
    [new Date(2026, 0, 1, 23, 59), 'yesterday, 23:59'],
    // The day before is in the last year.
    [new Date(2025, 11, 31, 8), '31 Dec 2025, 08:00'],
    [new Date(2026, 0, 12, 8), '12 Jan, 08:00'],
  ])('tells %s from the 2nd of January', (date, shown) => {
    expect(formatMoment(date.toISOString(), now)).toBe(shown);
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0s'],
    [59_499, '59s'],
    // Rounded up to a whole minute.
    [59_500, '1m 00s'],
    [185_000, '3m 05s'],
  ])('shows %d ms as %s', (ms, shown) => {
    expect(formatDuration(ms)).toBe(shown);
  });
});

describe('words', () => {
  it('counts in the plural, except one', () => {
    expect([0, 1, 1200].map(n => plural(n, 'account'))).toEqual([
      '0 accounts',
      '1 account',
      '1,200 accounts',
    ]);
    expect(plural(2, 'business', 'businesses')).toBe('2 businesses');
  });

  it('joins a list the way it is said', () => {
    expect([[], ['A'], ['A', 'B'], ['A', 'B', 'C']].map(joinWords)).toEqual([
      '',
      'A',
      'A and B',
      'A, B and C',
    ]);
  });
});
