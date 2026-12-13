import type { YearMonth } from './month.helper.js';

const MONTH_IN_YEAR = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * The months of a tax year in which a worker has salary records but no finalized payslip: pay that
 * reached the books outside a payroll run (imported, or entered by hand). Sorted, without
 * duplicates; rows of other years and malformed months are ignored.
 */
export function monthsPaidOutsidePayrollRuns(params: {
  year: number;
  salaryMonths: readonly string[];
  payslipMonths: readonly string[];
}): YearMonth[] {
  const covered = new Set(params.payslipMonths);
  const outside = new Set<string>();
  for (const month of params.salaryMonths) {
    const match = MONTH_IN_YEAR.exec(month);
    if (match && Number(match[1]) === params.year && !covered.has(month)) {
      outside.add(month);
    }
  }
  return [...outside].sort() as YearMonth[];
}

/** The warning of a form that is built from payroll runs only, for one worker's missing months. */
export function monthsOutsidePayrollRunsWarning(params: {
  workerName: string;
  year: number;
  months: readonly string[];
  /** true when the worker has no payroll-run month at all, so the form leaves the worker out */
  noRunMonths?: boolean;
}): string {
  const list = params.months.join(', ');
  const consequence = params.noRunMonths
    ? `none of the worker's pay in ${params.year} went through a payroll run, so the worker is left out of the form`
    : `the form covers only the months paid through payroll runs`;
  return `${params.workerName} has salary records for ${list} but no finalized payroll run in ${
    params.months.length === 1 ? 'that month' : 'those months'
  }: ${consequence}. Those months are not in the form.`;
}
