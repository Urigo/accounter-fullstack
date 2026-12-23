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
  /** The contributions of these payslips as printed on them (both reports), for reconciliation. */
  payslipSum: { employee: number; employer: number; total: number };
}

/** One Bituach Leumi column of the report of additional payments (report code 03). */
export interface Form102AdditionalColumn {
  /** Employees paid an additional payment this month. */
  employeeCount: number;
  /** The additional payments, in full. */
  totalWages: number;
  /** The part of them in the reduced band, of this month and the earlier months they belong to. */
  wagesInReducedBand: number;
  /** NI + health, employee and employer, on those payments. */
  contributions: number;
  /** The health insurance part of `contributions`. */
  health: number;
}

export interface Form102 {
  month: YearMonth;
  /**
   * The regular report (report code 01): the month's insurable income without additional
   * payments. `totalContributions` is what is paid for the month: both reports.
   */
  bituachLeumi: {
    /** 1: regular employees aged 18 to retirement age. */
    regular: Form102Column;
    /** 2: controlling shareholders aged 18 to retirement age. */
    controllingShareholders: Form102Column;
    /** 3: everyone else (under 18, retirement age, pensioners). */
    other: Form102Column;
    /** Both reports: the regular one and the one of additional payments. */
    totalContributions: number;
  };
  /**
   * The report of additional payments (report code 03): convalescence pay, bonuses and wage
   * differences, which Bituach Leumi spreads over the months they belong to. Empty columns in a
   * month without them.
   */
  additionalPayments: {
    regular: Form102AdditionalColumn;
    controllingShareholders: Form102AdditionalColumn;
    other: Form102AdditionalColumn;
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
 *
 * Additional payments (convalescence pay, bonuses, wage differences) are reported separately, as
 * payroll software files them: the regular report (code 01) has the month's pay without them, and
 * the report of additional payments (code 03) has them in full, with the contributions on the
 * shares spread to this month and to the earlier months they belong to.
 */
export function buildForm102(
  month: YearMonth,
  payslips: PayslipResult[],
  options?: GetRulesOptions,
): Form102 {
  const rules = getRules(month, { allowFallbackToLatestYear: true, ...options });
  const slips = payslips.filter(s => s.month === month);
  // payslips computed before the split carry everything in the regular report
  const regularOf = (s: PayslipResult) =>
    s.bituachLeumi.insurableRegular ?? s.bituachLeumi.insurableThisMonth;
  const additionalOf = (s: PayslipResult) => s.bituachLeumi.additionalPayments ?? 0;
  const column = (col: 1 | 2 | 3): Form102Column => {
    const group = slips.filter(s => s.bituachLeumi.form102Column === col && regularOf(s) > 0);
    const categories = [...new Set(group.map(s => s.bituachLeumi.category))] as BlCategory[];
    let raw = 0;
    let reducedTotal = 0;
    for (const cat of categories) {
      const r = rules.bituachLeumi.rates[cat];
      const max = rules.bituachLeumi.maxInsurable;
      const cs = group.filter(s => s.bituachLeumi.category === cat);
      const capped = cs.reduce((a, s) => a + Math.min(regularOf(s), max), 0);
      const lowE = cs.reduce(
        (a, s) => a + Math.min(regularOf(s), max, s.bituachLeumi.employeeReducedThreshold),
        0,
      );
      const lowR = cs.reduce(
        (a, s) => a + Math.min(regularOf(s), max, s.bituachLeumi.employerReducedThreshold),
        0,
      );
      reducedTotal += lowE;
      raw +=
        lowE * (r.employeeNiReduced + r.employeeHealthReduced) +
        (capped - lowE) * (r.employeeNiFull + r.employeeHealthFull) +
        lowR * r.employerReduced +
        (capped - lowR) * r.employerFull;
    }
    const employeeSum = group.reduce(
      (a, s) => a + s.bituachLeumi.nationalInsurance + s.bituachLeumi.health,
      0,
    );
    const employerSum = group.reduce((a, s) => a + s.bituachLeumi.employer, 0);
    // an older payslip has its additional payments in this report, with their earlier shares
    raw += group
      .filter(s => s.bituachLeumi.additionalPayments === undefined)
      .reduce((a, s) => a + s.bituachLeumi.earlierMonthsContributions, 0);
    return {
      employeeCount: group.length,
      totalWages: roundTo(
        group.reduce(
          (a, s) =>
            a +
            (s.bituachLeumi.additionalPayments === undefined ? s.insurableIncome : regularOf(s)),
          0,
        ),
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
  const additionalColumn = (col: 1 | 2 | 3): Form102AdditionalColumn => {
    const group = slips.filter(s => s.bituachLeumi.form102Column === col && additionalOf(s) > 0);
    return {
      employeeCount: group.length,
      totalWages: roundTo(
        group.reduce((a, s) => a + additionalOf(s), 0),
        2,
      ),
      wagesInReducedBand: roundTo(
        group.reduce((a, s) => a + (s.bituachLeumi.additionalReducedBandWages ?? 0), 0),
        2,
      ),
      contributions: Math.round(
        group.reduce((a, s) => a + (s.bituachLeumi.additionalContributions ?? 0), 0) + 1e-7,
      ),
      health: Math.round(
        group.reduce((a, s) => a + (s.bituachLeumi.additionalHealth ?? 0), 0) + 1e-7,
      ),
    };
  };
  const regular = column(1);
  const controllingShareholders = column(2);
  const other = column(3);
  const additional = {
    regular: additionalColumn(1),
    controllingShareholders: additionalColumn(2),
    other: additionalColumn(3),
  };
  const additionalTotal =
    additional.regular.contributions +
    additional.controllingShareholders.contributions +
    additional.other.contributions;
  const taxed = slips.filter(s => s.gross > 0 || s.taxableIncome > 0);
  return {
    month,
    bituachLeumi: {
      regular,
      controllingShareholders,
      other,
      totalContributions:
        regular.contributions +
        controllingShareholders.contributions +
        other.contributions +
        additionalTotal,
    },
    additionalPayments: { ...additional, totalContributions: additionalTotal },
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
