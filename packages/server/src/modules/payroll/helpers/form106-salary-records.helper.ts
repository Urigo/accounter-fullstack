import {
  employerDepositExcess,
  emptyExcess,
  getRules,
  monthsCountedInTaxYear,
} from '@accounter/israeli-payroll';
import type { YearMonth } from './month.helper.js';
import type { YtdState } from './payroll-engine.js';
import { depositWage, salaryRowGross, type SalaryHistoryRow } from './ytd-state.helper.js';

/**
 * Forms 106 and 126 of months that were not paid through a payroll run. Their figures are what the
 * salary records say was paid, withheld and deposited: nothing is calculated again, so the forms
 * agree with what the employee received.
 */

/** What Forms 106 and 126 take from the salary record of one month. */
export interface RecordedFormMonth {
  month: YearMonth;
  gross: number;
  /** gross pay and the imputed income (Hebrew: זקיפות) */
  taxableSalary: number;
  incomeTax: number;
  nationalInsurance: number;
  health: number;
  nationalInsuranceEmployer: number;
  pensionFundId: string | null;
  /** the wage the pension and severance deposits were made on */
  pensionWage: number;
  pensionEmployee: number;
  /** a record keeps no disability insurance of its own: it is part of this deposit */
  pensionEmployer: number;
  severance: number;
  trainingFundWage: number;
  trainingFundEmployee: number;
  trainingFundEmployer: number;
  creditPoints: number;
  /** what the points are worth in tax */
  creditPointsValue: number;
  /** the taxable parts of the employer's deposits, already in `taxableSalary` */
  excess: { employerPension: number; trainingFund: number; severance: number };
  /** the rest of the imputed income: benefits in kind, which a record does not tell apart */
  otherImputed: number;
  /** bonus and convalescence pay: Bituach Leumi spreads them, and a record does not say how */
  oneOffPay: number;
}

const num = (value: string | number | null | undefined): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * The wage a recorded deposit was made on. Payroll systems round deposits to whole shekels, so the
 * deposit over its rate can miss the wage by tens of shekels. When the deposit is that rate of the
 * base salary, or of the base salary and the global overtime, the wage is that pay exactly.
 */
function recordedDepositWage(
  row: SalaryHistoryRow,
  amount: number,
  rate: SalaryHistoryRow['pension_employee_percentage'],
): number {
  const base = num(row.base_salary);
  const exact = [base, base + num(row.global_additional_hours)].find(
    wage => amount > 0 && Math.abs((wage * num(rate)) / 100 - amount) <= 1,
  );
  return exact ?? depositWage(amount, rate, base);
}

/**
 * The months of `year` that `rows` (one worker's salary records) add to the forms, oldest first. A
 * month with a finalized payslip is taken from the payslip, so its record is left out.
 */
export function recordedFormMonths(params: {
  year: number;
  rows: readonly SalaryHistoryRow[];
  /** the worker's finalized payslips of the year */
  payslips: readonly { month: string; ytd: Pick<YtdState, 'excess'> }[];
  startDate: string | null;
  creditPointsOfMonth: (month: YearMonth) => number;
}): RecordedFormMonth[] {
  const payslips = [...params.payslips].sort((a, b) => a.month.localeCompare(b.month));
  const paidByRun = new Set(payslips.map(payslip => payslip.month));
  const rows = params.rows
    .filter(row => row.month.startsWith(`${params.year}-`) && !paidByRun.has(row.month))
    .sort((a, b) => a.month.localeCompare(b.month));

  // the exempt ceilings of employer deposits are cumulative over the tax year
  let excess: YtdState['excess'] = {
    trainingFund: emptyExcess(),
    employerPension: emptyExcess(),
    severance: emptyExcess(),
  };
  let previous = '';
  return rows.map(row => {
    const month = row.month as YearMonth;
    const carried = payslips.findLast(slip => slip.month < month && slip.month > previous);
    if (carried) {
      excess = carried.ytd.excess;
    }
    previous = month;

    const { pensionTax, incomeTax } = getRules(month, { allowFallbackToLatestYear: true });
    const gross = salaryRowGross(row);
    const creditPoints = params.creditPointsOfMonth(month);
    const pensionEmployee = num(row.pension_employee_amount);
    const pensionEmployer = num(row.pension_employer_amount);
    const severance = num(row.compensations_employer_amount);
    const trainingFundEmployee = num(row.training_fund_employee_amount);
    const trainingFundEmployer = num(row.training_fund_employer_amount);
    const pensionWage = pensionEmployee
      ? recordedDepositWage(row, pensionEmployee, row.pension_employee_percentage)
      : recordedDepositWage(row, pensionEmployer, row.pension_employer_percentage);
    const trainingFundWage = trainingFundEmployer
      ? recordedDepositWage(row, trainingFundEmployer, row.training_fund_employer_percentage)
      : recordedDepositWage(row, trainingFundEmployee, row.training_fund_employee_percentage);

    const months = monthsCountedInTaxYear(month, params.startDate);
    const excessOf = (
      state: YtdState['excess']['trainingFund'],
      deposit: number,
      wage: number,
      exemptRate: number,
      monthlyWageCap: number,
    ) =>
      employerDepositExcess({
        method: 'cumulative',
        state,
        deposit,
        wage,
        exemptRate,
        monthlyWageCap,
        months,
      });
    const trainingFund = excessOf(
      excess.trainingFund,
      trainingFundEmployer,
      trainingFundWage,
      pensionTax.trainingFundExemptRate,
      pensionTax.trainingFundSalaryCapMonthly,
    );
    const employerPension = excessOf(
      excess.employerPension,
      pensionEmployer,
      pensionWage,
      pensionTax.employerExemptRate,
      pensionTax.employerSalaryCapMonthly,
    );
    const severancePay = excessOf(
      excess.severance,
      severance,
      pensionWage,
      1 / 12,
      pensionTax.severanceCeilingAnnual,
    );
    excess = {
      trainingFund: trainingFund.state,
      employerPension: employerPension.state,
      severance: severancePay.state,
    };

    // The form prints these parts as included in the salary, so together they are never more than
    // the imputed income the record was taxed on.
    let imputed = Math.max(0, num(row.zkufot));
    const taxedPart = (benefit: number) => {
      const part = Math.min(Math.max(0, benefit), imputed);
      imputed -= part;
      return part;
    };
    const taxedExcess = {
      employerPension: taxedPart(employerPension.benefit),
      trainingFund: taxedPart(trainingFund.benefit),
      severance: taxedPart(severancePay.benefit),
    };

    return {
      month,
      gross,
      taxableSalary: gross + num(row.zkufot),
      incomeTax: num(row.tax_amount),
      nationalInsurance: num(row.social_security_amount_employee),
      health: num(row.health_payment_amount),
      nationalInsuranceEmployer: num(row.social_security_amount_employer),
      pensionFundId: row.pension_fund_id ?? null,
      pensionWage,
      pensionEmployee,
      pensionEmployer,
      severance,
      trainingFundWage,
      trainingFundEmployee,
      trainingFundEmployer,
      creditPoints,
      creditPointsValue: creditPoints * incomeTax.creditPointValue,
      excess: taxedExcess,
      otherImputed: imputed,
      oneOffPay: num(row.bonus) + num(row.recovery),
    };
  });
}
