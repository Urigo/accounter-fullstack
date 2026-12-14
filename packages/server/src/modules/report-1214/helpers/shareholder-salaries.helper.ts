import {
  salaryRowGross,
  type SalaryGrossColumns,
  type SalaryHistoryRow,
} from '../../payroll/helpers/ytd-state.helper.js';

/** The salary record columns the shareholder salaries read. */
export type ShareholderSalaryRow = Pick<SalaryHistoryRow, 'month'> &
  SalaryGrossColumns & { employee_id: string };

/** The salary of one shareholder in a tax year, split as record 1020 reports it. */
export interface ShareholderSalaryTotals {
  /** Salary of months 1-9 of the year. */
  months1To9: number;
  /** Salary of months 10-12 of the year. */
  months10To12: number;
}

/**
 * The salary each employee was paid in `year`, by employee business ID, split into months 1-9 and
 * 10-12 (form 1214 section ד). A month's salary is its gross pay as the salary charge ledger sums
 * it (`salaryRowGross`): base salary, overtime, bonus, gift, recovery pay, vacation pay-out,
 * reserve duty pay and travel; the notional income of employer deposits is not salary paid.
 *
 * The month is read as text (`YYYY-MM`, or a `YYYY-MM-DD` prefix); records of other years, or with
 * a month that cannot be read, are ignored. Amounts are rounded to agorot.
 */
export function shareholderSalaryTotals(
  rows: ReadonlyArray<ShareholderSalaryRow>,
  year: number,
): Map<string, ShareholderSalaryTotals> {
  const totals = new Map<string, ShareholderSalaryTotals>();
  for (const row of rows) {
    const match = /^(\d{4})-(\d{2})(?:-|$)/.exec(row.month);
    if (!match || Number(match[1]) !== year) {
      continue;
    }
    const month = Number(match[2]);
    if (month < 1 || month > 12) {
      continue;
    }
    const gross = salaryRowGross(row);
    const employeeTotals = totals.get(row.employee_id) ?? { months1To9: 0, months10To12: 0 };
    if (month <= 9) {
      employeeTotals.months1To9 += gross;
    } else {
      employeeTotals.months10To12 += gross;
    }
    totals.set(row.employee_id, employeeTotals);
  }
  for (const employeeTotals of totals.values()) {
    employeeTotals.months1To9 = Math.round(employeeTotals.months1To9 * 100) / 100;
    employeeTotals.months10To12 = Math.round(employeeTotals.months10To12 * 100) / 100;
  }
  return totals;
}
