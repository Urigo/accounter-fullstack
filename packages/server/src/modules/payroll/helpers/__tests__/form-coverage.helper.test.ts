import { describe, expect, it } from 'vitest';
import {
  monthsOutsidePayrollRunsWarning,
  monthsPaidOutsidePayrollRuns,
} from '../form-coverage.helper.js';

describe('monthsPaidOutsidePayrollRuns', () => {
  it('finds a transition year: January to June salary records, July to December payroll runs', () => {
    const payslipMonths = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
    const salaryMonths = [
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      // the records a finalized run wrote for itself
      ...payslipMonths,
    ];
    expect(monthsPaidOutsidePayrollRuns({ year: 2026, salaryMonths, payslipMonths })).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
    ]);
  });

  it('is empty when every salary month has a finalized payslip', () => {
    expect(
      monthsPaidOutsidePayrollRuns({
        year: 2026,
        salaryMonths: ['2026-03', '2026-04'],
        payslipMonths: ['2026-03', '2026-04'],
      }),
    ).toEqual([]);
  });

  it('ignores other years, malformed months, and duplicates, and sorts', () => {
    expect(
      monthsPaidOutsidePayrollRuns({
        year: 2026,
        salaryMonths: ['2026-05', '2025-12', '2027-01', '2026-13', 'junk', '2026-02', '2026-05'],
        payslipMonths: [],
      }),
    ).toEqual(['2026-02', '2026-05']);
  });

  it('is empty without salary records', () => {
    expect(
      monthsPaidOutsidePayrollRuns({ year: 2026, salaryMonths: [], payslipMonths: ['2026-01'] }),
    ).toEqual([]);
  });
});

describe('monthsOutsidePayrollRunsWarning', () => {
  it('names the worker and the months, and says the form covers only payroll-run months', () => {
    const warning = monthsOutsidePayrollRunsWarning({
      workerName: 'Dana Levi',
      year: 2026,
      months: ['2026-01', '2026-02'],
    });
    expect(warning).toContain('Dana Levi');
    expect(warning).toContain('2026-01, 2026-02');
    expect(warning).toContain('covers only the months paid through payroll runs');
  });

  it('says so when the worker has no run month at all', () => {
    const warning = monthsOutsidePayrollRunsWarning({
      workerName: 'Dana Levi',
      year: 2026,
      months: ['2026-06'],
      noRunMonths: true,
    });
    expect(warning).toContain('left out of the form');
    expect(warning).toContain('that month');
  });
});
