import { describe, expect, it } from 'vitest';
import { bankName, formatRatio, parseCellText, sheetsOf } from '../helpers.js';

describe('sheetsOf', () => {
  it('puts ten lines on a sheet, and one empty sheet for no lines', () => {
    const lines = Array.from({ length: 21 }, (_, index) => index);
    expect(sheetsOf(lines).map(sheet => sheet.length)).toEqual([10, 10, 1]);
    expect(sheetsOf(lines.slice(0, 10)).map(sheet => sheet.length)).toEqual([10]);
    expect(sheetsOf([])).toEqual([[]]);
  });
});

describe('parseCellText', () => {
  it('takes what the server takes, without thousands separators', () => {
    expect(parseCellText('AMOUNT', ' 1,250 ')).toEqual({ value: '1250' });
    expect(parseCellText('COUNT', '2')).toEqual({ value: '2' });
    expect(parseCellText('RATIO', '1.0525')).toEqual({ value: '1.0525' });
    expect(parseCellText('DATE', '2024-02-29')).toEqual({ value: '2024-02-29' });
    expect(parseCellText('BOOLEAN', 'false')).toEqual({ value: 'false' });
  });

  it.each([
    ['AMOUNT', '-5'],
    ['AMOUNT', '12.5'],
    ['AMOUNT', ''],
    ['COUNT', '1000'],
    ['RATIO', '0.98'],
    ['RATIO', 'x'],
    ['DATE', '29/02/2024'],
    ['BOOLEAN', ''],
  ] as const)('refuses %s "%s"', (kind, text) => {
    expect(parseCellText(kind, text)).toHaveProperty('error');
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
