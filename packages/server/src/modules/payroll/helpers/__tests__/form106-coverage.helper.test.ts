import { describe, expect, it } from 'vitest';
import { form106Warnings } from '../form106-coverage.helper.js';
import { monthRange, type YearMonth } from '../month.helper.js';
import { formWorker } from './payroll-fixtures.js';

/** The warnings of a Form 106 for 2026 with pay in the months `from` to `to`. */
const warningsOf = (
  [from, to]: [YearMonth, YearMonth],
  thisMonth: YearMonth,
  employment: { startDate?: string; endDate?: string } = {},
) =>
  form106Warnings({
    year: 2026,
    worker: formWorker({ startDate: '2024-01-01', ...employment }),
    paid: monthRange(from, to).map(month => ({ month })),
    thisMonth,
  });

describe('form106Warnings', () => {
  it('names December in early January, before its payroll is finalized', () => {
    expect(warningsOf(['2026-01', '2026-11'], '2027-01')).toEqual([
      'Form 106 for 2026 leaves out months with no recorded pay: 2026-12.',
    ]);
  });

  it('names every month without pay, such as those before the payroll was kept here', () => {
    expect(warningsOf(['2026-04', '2026-11'], '2027-02')).toEqual([
      'Form 106 for 2026 leaves out months with no recorded pay: 2026-01, 2026-02, 2026-03, 2026-12.',
    ]);
  });

  it('has nothing to say about a year that is paid in full', () => {
    expect(warningsOf(['2026-01', '2026-12'], '2027-01')).toEqual([]);
  });

  it('misses only months that are over', () => {
    expect(warningsOf(['2026-01', '2026-11'], '2026-12')).toEqual([]);
    expect(warningsOf(['2026-01', '2026-10'], '2026-12')).toEqual([
      'Form 106 for 2026 leaves out months with no recorded pay: 2026-11.',
    ]);
  });

  it('misses no month before the worker started or after they left', () => {
    const employment = { startDate: '2026-03-15', endDate: '2026-08-10' };
    expect(warningsOf(['2026-03', '2026-08'], '2027-01', employment)).toEqual([]);
    expect(warningsOf(['2026-03', '2026-07'], '2027-01', employment)).toEqual([
      'Form 106 for 2026 leaves out months with no recorded pay: 2026-08.',
    ]);
  });
});
