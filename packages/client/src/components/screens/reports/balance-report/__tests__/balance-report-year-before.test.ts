import { describe, expect, it } from 'vitest';
import { lastDayYearBefore, yearAfterKey, yearBeforeKey } from '../balance-report-year-before.js';

describe('the same days a year earlier', () => {
  it('ends on the same day, and a whole month stays whole', () => {
    expect(lastDayYearBefore('2026-12-24')).toBe('2025-12-24');
    expect(lastDayYearBefore('2026-01-31')).toBe('2025-01-31');
    expect(lastDayYearBefore('2024-02-29')).toBe('2023-02-28');
    expect(lastDayYearBefore('2025-02-28')).toBe('2024-02-29');
    expect(lastDayYearBefore('2024-02-28')).toBe('2023-02-28');
  });

  it('finds the period of the other year, whatever its length', () => {
    expect(['2025-07', '2025-Q3', '2025-H2', '2025'].map(yearAfterKey)).toEqual([
      '2026-07',
      '2026-Q3',
      '2026-H2',
      '2026',
    ]);
    expect(yearBeforeKey('2026-Q1')).toBe('2025-Q1');
  });
});
