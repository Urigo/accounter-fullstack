import { describe, expect, it } from 'vitest';
import { classifyAuditedMonths } from '../salary-history-audit.helper.js';

describe('classifyAuditedMonths', () => {
  const months = ['2026-01', '2026-02', '2026-03'];

  it('marks a month checked only when something in it was audited', () => {
    const result = classifyAuditedMonths(
      months,
      new Map([
        ['2026-01', 2],
        ['2026-03', 1],
      ]),
    );
    expect(result).toEqual({
      checkedMonths: ['2026-01', '2026-03'],
      uncheckedMonths: ['2026-02'],
    });
  });

  it('leaves a month unchecked when every row of it was skipped', () => {
    // rows of other businesses, or rows the audit could not rebuild, never reach the count
    const result = classifyAuditedMonths(months, new Map([['2026-02', 0]]));
    expect(result.checkedMonths).toEqual([]);
    expect(result.uncheckedMonths).toEqual(months);
  });

  it('keeps the order of the range', () => {
    const result = classifyAuditedMonths(months, new Map(months.map(month => [month, 1])));
    expect(result).toEqual({ checkedMonths: months, uncheckedMonths: [] });
  });

  it('handles an empty range', () => {
    expect(classifyAuditedMonths([], new Map())).toEqual({
      checkedMonths: [],
      uncheckedMonths: [],
    });
  });
});
