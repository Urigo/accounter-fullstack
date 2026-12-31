import { describe, expect, it } from 'vitest';
import { parseCellText } from '../cell-text.js';

describe('parseCellText', () => {
  it('takes what the server takes, without thousands separators', () => {
    expect(parseCellText('AMOUNT', ' 1,250 ')).toEqual({ value: '1250' });
    expect(parseCellText('COUNT', '2')).toEqual({ value: '2' });
    expect(parseCellText('RATIO', '1.0525')).toEqual({ value: '1.0525' });
    expect(parseCellText('DATE', '2024-02-29')).toEqual({ value: '2024-02-29' });
    expect(parseCellText('BOOLEAN', 'false')).toEqual({ value: 'false' });
    expect(parseCellText('TEXT', ' Fees, 2025 ')).toEqual({ value: 'Fees, 2025' });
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
    ['TEXT', ' '],
    ['TEXT', 'x'.repeat(51)],
  ] as const)('refuses %s "%s"', (kind, text) => {
    expect(parseCellText(kind, text)).toHaveProperty('error');
  });
});
