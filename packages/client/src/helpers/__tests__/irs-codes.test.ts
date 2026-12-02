import { describe, expect, it } from 'vitest';
import {
  BALANCE_SHEET_CODE_NAMES,
  PROFIT_LOSS_CODE_NAMES,
  TAX_ADJUSTMENT_CODE_NAMES,
} from '@accounter/shaam6111-generator/code-names';
import { rankOptions } from '../../lib/command-search.js';
import { formatIrsCode, getIrsCodeName, getIrsCodeOptions } from '../irs-codes.js';

const ALL_CODES = [
  ...Object.keys(TAX_ADJUSTMENT_CODE_NAMES),
  ...Object.keys(PROFIT_LOSS_CODE_NAMES),
  ...Object.keys(BALANCE_SHEET_CODE_NAMES),
];

function search(query: string): string[] {
  return rankOptions(getIrsCodeOptions(), query, option => [option.label, option.description]).map(
    option => option.value,
  );
}

describe('getIrsCodeOptions', () => {
  it('includes every code from all three SHAAM 6111 lists, once', () => {
    const values = getIrsCodeOptions().map(option => option.value);
    // The lists must not collide, or merging them would silently drop a code.
    expect(new Set(ALL_CODES).size).toBe(ALL_CODES.length);
    expect(values).toHaveLength(ALL_CODES.length);
    expect(new Set(values)).toEqual(new Set(ALL_CODES));
  });

  it('is sorted by numeric code', () => {
    const codes = getIrsCodeOptions().map(option => Number(option.value));
    expect(codes).toEqual([...codes].sort((a, b) => a - b));
  });

  it('labels each option as `name (code)` and names its report section', () => {
    const options = new Map(getIrsCodeOptions().map(option => [option.value, option]));
    expect(options.get('7110')).toEqual({
      value: '7110',
      label: `${BALANCE_SHEET_CODE_NAMES[7110]} (7110)`,
      description: 'Balance sheet',
    });
    expect(options.get('1010')?.label).toBe(`${PROFIT_LOSS_CODE_NAMES[1010]} (1010)`);
    expect(options.get('1010')?.description).toBe('Profit & loss');
    expect(options.get('100')?.label).toBe(`${TAX_ADJUSTMENT_CODE_NAMES[100]} (100)`);
    expect(options.get('100')?.description).toBe('Tax adjustment');
  });
});

describe('IRS code search', () => {
  it('finds a code by its exact number', () => {
    expect(search('7110')).toEqual(['7110']);
  });

  it('finds codes by a partial number', () => {
    const results = search('711');
    expect(results).toContain('7110');
    expect(results.every(code => `${getIrsCodeName(code)} (${code})`.includes('711'))).toBe(true);
  });

  it('finds a code by a Hebrew name substring', () => {
    // BALANCE_SHEET_CODE_NAMES[7110] is 'שקלים'.
    const fragment = BALANCE_SHEET_CODE_NAMES[7110].slice(0, 3);
    expect(search(fragment)).toContain('7110');
  });

  it('finds codes by name regardless of surrounding whitespace', () => {
    expect(search(`  ${BALANCE_SHEET_CODE_NAMES[7110]}  `)).toContain('7110');
  });

  it('returns nothing for a query that matches no code or name', () => {
    expect(search('zzz-no-such-code')).toEqual([]);
  });
});

describe('formatIrsCode', () => {
  it('formats a known code as `name (code)`', () => {
    expect(formatIrsCode(7110)).toBe(`${BALANCE_SHEET_CODE_NAMES[7110]} (7110)`);
    expect(formatIrsCode('7110')).toBe(formatIrsCode(7110));
  });

  it('keeps a code outside the lists visible as `Unknown (code)`', () => {
    expect(getIrsCodeName(123)).toBeUndefined();
    expect(formatIrsCode(123)).toBe('Unknown (123)');
  });
});
