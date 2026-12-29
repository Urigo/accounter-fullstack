import { describe, expect, it } from 'vitest';
import { bankName, formatRatio, sheetsOf } from '../helpers.js';

describe('sheetsOf', () => {
  it('puts ten lines on a sheet, and one empty sheet for no lines', () => {
    const lines = Array.from({ length: 21 }, (_, index) => index);
    expect(sheetsOf(lines).map(sheet => sheet.length)).toEqual([10, 10, 1]);
    expect(sheetsOf(lines.slice(0, 10)).map(sheet => sheet.length)).toEqual([10]);
    expect(sheetsOf([])).toEqual([[]]);
  });
});

describe('formats', () => {
  it('prints an index ratio with four to six decimals', () => {
    expect(formatRatio(1.05)).toBe('1.0500');
    expect(formatRatio(1.012_345_678)).toBe('1.012346');
  });

  it('names a bank it knows, and gives the number of another', () => {
    expect(bankName(12)).toBe('בנק הפועלים');
    expect(bankName(99)).toBe('בנק 99');
  });
});
