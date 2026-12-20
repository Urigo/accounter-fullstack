import { describe, expect, it } from 'vitest';
import {
  accrualAccountLabel,
  accrualRefusal,
  parseClosingYearShare,
  proposedSpread,
} from '../cutoff-proposal.js';

describe('proposedSpread', () => {
  it('names the closing year, with no amount for the whole bill', () => {
    expect(proposedSpread(2030)).toEqual([{ year: '2030-12-31' }]);
    expect(proposedSpread(2030, null)).toEqual([{ year: '2030-12-31' }]);
  });

  it('carries a partial closing-year share', () => {
    expect(proposedSpread(2030, 400)).toEqual([{ year: '2030-12-31', amount: 400 }]);
  });
});

describe('parseClosingYearShare', () => {
  it('reads empty, and the whole amount, as the whole bill', () => {
    expect(parseClosingYearShare('', 1000)).toEqual({ share: null });
    expect(parseClosingYearShare('1,000', 1000)).toEqual({ share: null });
  });

  it('reads a partial share', () => {
    expect(parseClosingYearShare(' 250.5 ', 1000)).toEqual({ share: 250.5 });
  });

  it('refuses what is not a positive amount up to the net amount', () => {
    expect(parseClosingYearShare('abc', 1000).error).toBeDefined();
    expect(parseClosingYearShare('-5', 1000).error).toBeDefined();
    expect(parseClosingYearShare('1500', 1000).error).toBeDefined();
  });
});

describe('accrualAccountLabel', () => {
  it('accrues an expense to expenses to pay and an income to income to collect', () => {
    expect(accrualAccountLabel('EXPENSE')).toBe('expenses to pay');
    expect(accrualAccountLabel('INCOME')).toBe('income to collect');
  });
});

describe('accrualRefusal', () => {
  it('passes on the refusal of the proposal', () => {
    expect(accrualRefusal({ proposal: { refusal: 'no' } }, 2030, null)).toBe('no');
  });

  it('refuses a locked year for a bill with no proposal', () => {
    expect(accrualRefusal({ proposal: null }, 2030, '2030-12-31')).toContain('locked up to');
    expect(accrualRefusal({ proposal: null }, 2030, '2030-06-30')).toBeNull();
    expect(accrualRefusal({ proposal: null }, 2030, null)).toBeNull();
  });
});
