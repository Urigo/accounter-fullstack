import type { YearMonth } from '../dates.js';
import { roundTo } from '../money.js';
import { getRules, type GetRulesOptions } from '../rules/index.js';
import type { BlCategory } from '../rules/types.js';
import type { PayslipResult } from '../types.js';

export interface Form102Column {
  /** Employees with insurable income this month. */
  employeeCount: number;
  /** Insurable wages paid this month. */
  totalWages: number;
  /** Wages in the employee's reduced band. */
  wagesInReducedBand: number;
  /** NI + health, employee and employer, computed on the column's summed wages (as the form does). */
  contributions: number;
  /** The same contributions summed from the payslips, for reconciliation. */
  payslipSum: { employee: number; employer: number; total: number };
}

export interface Form102 {
  month: YearMonth;
  bituachLeumi: {
    /** 1: regular employees aged 18 to retirement age. */
    regular: Form102Column;
    /** 2: controlling shareholders aged 18 to retirement age. */
    controllingShareholders: Form102Column;
    /** 3: everyone else (under 18, retirement age, pensioners). */
    other: Form102Column;
    totalContributions: number;
  };
  incomeTax: {
    employeeCount: number;
    /** Total salary paid, whether or not tax was withheld (gross pay). */
    totalSalaries: number;
    /** Taxable salary (printed taxable income plus reserve-duty pay). */
    taxableSalaries: number;
    taxWithheld: number;
  };
}

/**
 * Form 102 for a month, built from the month's payslips. Bituach Leumi columns are computed on the
 * summed wages of each column (and each category inside column 3), not as the sum of the payslips:
 * reduced band = Σ min(wage, the employee's band), full band = Σ min(wage, max) − reduced band.
 * Contributions on additional payments attributed to earlier months are added unrounded.
 */
export function buildForm102(
  month: YearMonth,
  payslips: PayslipResult[],
  options?: GetRulesOptions,
): Form102 {
  const rules = getRules(month, { allowFallbackToLatestYear: true, ...options });
  const slips = payslips.filter(s => s.month === month);
  const column = (col: 1 | 2 | 3): Form102Column => {
    const group = slips.filter(s => s.bituachLeumi.form102Column === col && s.insurableIncome > 0);
    const categories = [...new Set(group.map(s => s.bituachLeumi.category))] as BlCategory[];
    let raw = 0;
    let reducedTotal = 0;
    for (const cat of categories) {
      const r = rules.bituachLeumi.rates[cat];
      const max = rules.bituachLeumi.maxInsurable;
      const cs = group.filter(s => s.bituachLeumi.category === cat);
      const capped = cs.reduce((a, s) => a + Math.min(s.bituachLeumi.insurableThisMonth, max), 0);
      const lowE = cs.reduce(
        (a, s) =>
          a +
          Math.min(s.bituachLeumi.insurableThisMonth, max, s.bituachLeumi.employeeReducedThreshold),
        0,
      );
      const lowR = cs.reduce(
        (a, s) =>
          a +
          Math.min(s.bituachLeumi.insurableThisMonth, max, s.bituachLeumi.employerReducedThreshold),
        0,
      );
      reducedTotal += lowE;
      raw +=
        lowE * (r.employeeNiReduced + r.employeeHealthReduced) +
        (capped - lowE) * (r.employeeNiFull + r.employeeHealthFull) +
        lowR * r.employerReduced +
        (capped - lowR) * r.employerFull;
    }
    // contributions on shares of additional payments attributed to earlier months
    const employeeSum = group.reduce(
      (a, s) => a + s.bituachLeumi.nationalInsurance + s.bituachLeumi.health,
      0,
    );
    const employerSum = group.reduce((a, s) => a + s.bituachLeumi.employer, 0);
    raw += group.reduce((a, s) => a + s.bituachLeumi.earlierMonthsContributions, 0);
    return {
      employeeCount: group.length,
      totalWages: roundTo(
        group.reduce((a, s) => a + s.insurableIncome, 0),
        2,
      ),
      wagesInReducedBand: roundTo(reducedTotal, 2),
      contributions: Math.round(raw + 1e-7),
      payslipSum: {
        employee: roundTo(employeeSum, 2),
        employer: roundTo(employerSum, 2),
        total: roundTo(employeeSum + employerSum, 2),
      },
    };
  };
  const regular = column(1);
  const controllingShareholders = column(2);
  const other = column(3);
  const taxed = slips.filter(s => s.gross > 0 || s.taxableIncome > 0);
  return {
    month,
    bituachLeumi: {
      regular,
      controllingShareholders,
      other,
      totalContributions:
        regular.contributions + controllingShareholders.contributions + other.contributions,
    },
    incomeTax: {
      employeeCount: taxed.length,
      totalSalaries: roundTo(
        slips.reduce((a, s) => a + s.gross, 0),
        2,
      ),
      taxableSalaries: roundTo(
        slips.reduce((a, s) => a + s.taxableIncome + s.reserveDutyPay, 0),
        2,
      ),
      taxWithheld: roundTo(
        slips.reduce((a, s) => a + s.incomeTax.amount, 0),
        2,
      ),
    },
  };
}
