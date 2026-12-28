import { describe, expect, it } from 'vitest';
import {
  BALANCE_SHEET_CODE_NAMES,
  PROFIT_LOSS_CODE_NAMES,
  TAX_ADJUSTMENT_CODE_NAMES,
} from '@accounter/shaam6111-generator/code-names';
import {
  BALANCE_SHEET_LAYOUT,
  layoutLines,
  PROFIT_AND_LOSS_LAYOUT,
  TAX_ADJUSTMENT_LAYOUT,
  type FormBlock,
} from '../form-layout.js';
import {
  AUDIT_OPINION_OPTIONS,
  BUSINESS_TYPE_OPTIONS,
  choiceOptionLabel,
  IFRS_REPORTING_OPTIONS,
} from '../header-labels.js';

const parts: [string, readonly FormBlock[], Record<number, string>][] = [
  ['profit and loss', PROFIT_AND_LOSS_LAYOUT, PROFIT_LOSS_CODE_NAMES],
  ['tax adjustment', TAX_ADJUSTMENT_LAYOUT, TAX_ADJUSTMENT_CODE_NAMES],
  ['balance sheet', BALANCE_SHEET_LAYOUT, BALANCE_SHEET_CODE_NAMES],
];

describe('the printed layout of form 6111', () => {
  it.each(parts)('lists every %s code of the file exactly once', (_name, layout, codeNames) => {
    const codes = layoutLines(layout).map(line => line.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect([...codes].sort((a, b) => a - b)).toEqual(
      Object.keys(codeNames)
        .map(Number)
        .sort((a, b) => a - b),
    );
  });

  it.each(parts)('gives every %s line its printed text', (_name, layout) => {
    for (const line of layoutLines(layout)) {
      expect(line.label.trim(), `code ${line.code}`).not.toBe('');
    }
  });

  it('keeps the printed order where it is not the numeric one', () => {
    const codes = layoutLines(PROFIT_AND_LOSS_LAYOUT).map(line => line.code);
    // general and administrative: options (3513) are printed before the related costs (3512)
    expect(codes.indexOf(3513)).toBeLessThan(codes.indexOf(3512));
    // the total before tax closes the operating sections and precedes the tax section
    expect(codes.indexOf(6666)).toBeGreaterThan(codes.indexOf(5300));
    expect(codes.indexOf(6666)).toBeLessThan(codes.indexOf(5610));
    // non-current assets held for sale (8700) are printed before prepaid expenses (8200)
    const balance = layoutLines(BALANCE_SHEET_LAYOUT).map(line => line.code);
    expect(balance.indexOf(8700)).toBeLessThan(balance.indexOf(8210));
  });
});

describe('the choice questions of form 6111', () => {
  it('lists every answer with its number and its text', () => {
    for (const option of [
      ...BUSINESS_TYPE_OPTIONS,
      ...IFRS_REPORTING_OPTIONS,
      ...AUDIT_OPINION_OPTIONS,
    ]) {
      expect(option.text, option.value).not.toBe('');
      expect(choiceOptionLabel(option)).toBe(`${option.code} - ${option.text}`);
    }
    expect(AUDIT_OPINION_OPTIONS.map(option => option.code)).toEqual([1, 2, 3, 4, 5, 6, 9]);
  });
});
