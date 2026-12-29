import { describe, expect, it } from 'vitest';
import {
  BALANCE_SHEET_CODE_NAMES,
  BALANCE_SHEET_SUMMARY_CODES,
  PROFIT_LOSS_CODE_NAMES,
  PROFIT_LOSS_SUMMARY_CODES,
  TAX_ADJUSTMENT_CODE_NAMES,
  TAX_ADJUSTMENT_SUMMARY_CODES,
} from '@accounter/shaam6111-generator/code-names';
import { rankOptions } from '../../lib/command-search.js';
import {
  formatIrsCode,
  getIrsCodeName,
  getIrsCodeSource,
  shouldClearIrsCodeOnSortCodeChange,
  toOwnIrsCode,
  getIrsCodeOptions,
  isIrsSummaryCode,
} from '../irs-codes.js';

const ALL_CODES = [
  ...Object.keys(TAX_ADJUSTMENT_CODE_NAMES),
  ...Object.keys(PROFIT_LOSS_CODE_NAMES),
  ...Object.keys(BALANCE_SHEET_CODE_NAMES),
];

const SUMMARY_CODES = [
  ...TAX_ADJUSTMENT_SUMMARY_CODES,
  ...PROFIT_LOSS_SUMMARY_CODES,
  ...BALANCE_SHEET_SUMMARY_CODES,
].map(String);

const ASSIGNABLE_CODES = ALL_CODES.filter(code => !SUMMARY_CODES.includes(code));

function search(query: string): string[] {
  return rankOptions(getIrsCodeOptions(), query, option => [option.label, option.description]).map(
    option => option.value,
  );
}

describe('getIrsCodeOptions', () => {
  it('includes every assignable code from all three SHAAM 6111 lists, once', () => {
    const values = getIrsCodeOptions().map(option => option.value);
    // The lists must not collide, or merging them would silently drop a code.
    expect(new Set(ALL_CODES).size).toBe(ALL_CODES.length);
    expect(values).toHaveLength(ASSIGNABLE_CODES.length);
    expect(new Set(values)).toEqual(new Set(ASSIGNABLE_CODES));
  });

  it('leaves out summary codes, which are computed from other codes', () => {
    const values = new Set(getIrsCodeOptions().map(option => option.value));
    // Every summary code is a real code in its list.
    expect(SUMMARY_CODES.every(code => ALL_CODES.includes(code))).toBe(true);
    for (const code of SUMMARY_CODES) {
      expect(values.has(code)).toBe(false);
    }
    // e.g. total assets, total current assets, P&L bottom line, total taxable income
    for (const code of ['8888', '7000', '7100', '6666', '1000', '500']) {
      expect(values.has(code)).toBe(false);
    }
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
    expect(options.get('110')?.label).toBe(`${TAX_ADJUSTMENT_CODE_NAMES[110]} (110)`);
    expect(options.get('110')?.description).toBe('Tax adjustment');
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

describe('isIrsSummaryCode', () => {
  it('tells summary codes from assignable ones', () => {
    expect(isIrsSummaryCode(7100)).toBe(true);
    expect(isIrsSummaryCode('6666')).toBe(true);
    expect(isIrsSummaryCode(370)).toBe(true);
    expect(isIrsSummaryCode(7110)).toBe(false);
    expect(isIrsSummaryCode(123)).toBe(false);
  });
});

describe('formatIrsCode', () => {
  it('still names a summary code', () => {
    expect(formatIrsCode(7100)).toBe(`${BALANCE_SHEET_CODE_NAMES[7100]} (7100)`);
  });

  it('formats a known code as `name (code)`', () => {
    expect(formatIrsCode(7110)).toBe(`${BALANCE_SHEET_CODE_NAMES[7110]} (7110)`);
    expect(formatIrsCode('7110')).toBe(formatIrsCode(7110));
  });

  it('keeps a code outside the lists visible as `Unknown (code)`', () => {
    expect(getIrsCodeName(123)).toBeUndefined();
    expect(formatIrsCode(123)).toBe('Unknown (123)');
  });
});

describe('getIrsCodeSource', () => {
  it("is derived when the entity has no IRS code and its sort code has a default", () => {
    expect(getIrsCodeSource(null, 2400)).toBe('derived');
    expect(getIrsCodeSource(undefined, 2400)).toBe('derived');
    expect(getIrsCodeSource('', 2400)).toBe('derived');
  });

  it("is redundant when the entity's IRS code equals its sort code's default", () => {
    expect(getIrsCodeSource(2400, 2400)).toBe('redundant');
    expect(getIrsCodeSource('2400', 2400)).toBe('redundant');
  });

  it("is an override when the entity's IRS code differs, or the sort code has no default", () => {
    expect(getIrsCodeSource(2300, 2400)).toBe('override');
    expect(getIrsCodeSource(2300, null)).toBe('override');
  });

  it('is none when there is neither', () => {
    expect(getIrsCodeSource(null, null)).toBe('none');
    expect(getIrsCodeSource(undefined, undefined)).toBe('none');
  });
});

describe('toOwnIrsCode', () => {
  it("keeps no code of its own for the sort code's default", () => {
    expect(toOwnIrsCode(2400, 2400)).toBeNull();
  });

  it('keeps any other code', () => {
    expect(toOwnIrsCode(2300, 2400)).toBe(2300);
    expect(toOwnIrsCode(2300, null)).toBe(2300);
    expect(toOwnIrsCode(null, 2400)).toBeNull();
    expect(toOwnIrsCode(null, undefined)).toBeNull();
  });
});

describe('shouldClearIrsCodeOnSortCodeChange', () => {
  it('keeps an override when the new sort code has another default', () => {
    expect(
      shouldClearIrsCodeOnSortCodeChange({
        irsCode: 2300,
        previousDefaultIrsCode: 2400,
        nextDefaultIrsCode: 2500,
      }),
    ).toBe(false);
  });

  it("clears a code equal to the new sort code's default", () => {
    expect(
      shouldClearIrsCodeOnSortCodeChange({
        irsCode: 2500,
        previousDefaultIrsCode: 2400,
        nextDefaultIrsCode: 2500,
      }),
    ).toBe(true);
  });

  it("clears a copy of the previous sort code's default when the new sort code has none", () => {
    expect(
      shouldClearIrsCodeOnSortCodeChange({
        irsCode: 2400,
        previousDefaultIrsCode: 2400,
        nextDefaultIrsCode: null,
      }),
    ).toBe(true);
  });

  it('keeps a deliberate override when the new sort code has no default', () => {
    expect(
      shouldClearIrsCodeOnSortCodeChange({
        irsCode: 2300,
        previousDefaultIrsCode: 2400,
        nextDefaultIrsCode: null,
      }),
    ).toBe(false);
    expect(
      shouldClearIrsCodeOnSortCodeChange({
        irsCode: 2300,
        previousDefaultIrsCode: null,
        nextDefaultIrsCode: undefined,
      }),
    ).toBe(false);
  });

  it('has nothing to clear when there is no own IRS code', () => {
    expect(
      shouldClearIrsCodeOnSortCodeChange({
        irsCode: null,
        previousDefaultIrsCode: 2400,
        nextDefaultIrsCode: 2500,
      }),
    ).toBe(false);
  });
});
