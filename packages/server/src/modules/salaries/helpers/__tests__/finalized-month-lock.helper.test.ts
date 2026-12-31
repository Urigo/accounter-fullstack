import { describe, expect, it } from 'vitest';
import {
  findFinalizedMonths,
  finalizedMonthsError,
  isFinalizedMonthsError,
  SALARY_MONTH_FINALIZED_CODE,
} from '../finalized-month-lock.helper.js';

describe('findFinalizedMonths', () => {
  const runs = [
    { month: '2026-01', status: 'FINALIZED' },
    { month: '2026-02', status: 'APPROVED' },
    { month: '2026-03', status: 'DRAFT' },
    { month: '2026-04', status: 'IN_REVIEW' },
    { month: '2026-05', status: 'FINALIZED' },
  ];

  it('returns only requested months whose run is finalized', () => {
    expect(findFinalizedMonths(['2026-01', '2026-02', '2026-03', '2026-04'], runs)).toEqual([
      '2026-01',
    ]);
  });

  it('leaves months with no run unlocked', () => {
    expect(findFinalizedMonths(['2025-12', '2026-06'], runs)).toEqual([]);
  });

  it('ignores finalized runs of months that were not requested', () => {
    expect(findFinalizedMonths(['2026-02'], runs)).toEqual([]);
  });

  it('sorts and de-duplicates', () => {
    expect(findFinalizedMonths(['2026-05', '2026-01', '2026-05'], runs)).toEqual([
      '2026-01',
      '2026-05',
    ]);
  });

  it('handles no months and no runs', () => {
    expect(findFinalizedMonths([], runs)).toEqual([]);
    expect(findFinalizedMonths(['2026-01'], [])).toEqual([]);
  });
});

describe('finalizedMonthsError', () => {
  it('names a single month and carries the code', () => {
    const error = finalizedMonthsError(['2026-01']);
    expect(error.message).toContain('month 2026-01');
    expect(error.message).toContain('finalized');
    expect(error.extensions.code).toBe(SALARY_MONTH_FINALIZED_CODE);
    expect(isFinalizedMonthsError(error)).toBe(true);
  });

  it('names every month of a batch', () => {
    const error = finalizedMonthsError(['2026-01', '2026-05']);
    expect(error.message).toContain('months 2026-01, 2026-05');
    expect(error.extensions.months).toEqual(['2026-01', '2026-05']);
  });

  it('is not confused with other errors', () => {
    expect(isFinalizedMonthsError(new Error('x'))).toBe(false);
  });
});
