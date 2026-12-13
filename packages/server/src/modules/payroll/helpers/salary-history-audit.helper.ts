import type { RecordedPayslip } from '@accounter/israeli-payroll';
import type { EngineWorkerMonth, PayComponent } from './payroll-engine.js';
import type { SalaryHistoryRow } from './ytd-state.helper.js';

/**
 * Splits the audited range into the months in which something was audited and the months in which
 * nothing was. `auditedPerMonth` counts, per month, the payslips and salary records of the owner's
 * workers that went into the audit: a month with stored rows that all belong to other businesses,
 * or that the audit could not rebuild, was not checked.
 */
export function classifyAuditedMonths(
  months: readonly string[],
  auditedPerMonth: ReadonlyMap<string, number>,
): { checkedMonths: string[]; uncheckedMonths: string[] } {
  const checkedMonths: string[] = [];
  const uncheckedMonths: string[] = [];
  for (const month of months) {
    ((auditedPerMonth.get(month) ?? 0) > 0 ? checkedMonths : uncheckedMonths).push(month);
  }
  return { checkedMonths, uncheckedMonths };
}

type Numeric = string | number | null | undefined;

const num = (value: Numeric): number => {
  if (value == null || value === '') {
    return 0;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * A salary record's month as the audit re-checks it: the worker's facts as they are now (funds,
 * tax profile, start date), with the pay the record says was paid in place of the terms.
 *
 * The record's amounts are what was paid, after any proration: the base salary goes in as a pay
 * item, not as terms, so a month of joining or leaving is not prorated a second time, and an hourly
 * worker's pay needs no hours. The audit then checks what the rules make of that pay: the tax,
 * Bituach Leumi, health and the deposits.
 */
export function salaryRowAsWorkerMonth(
  worker: EngineWorkerMonth,
  row: SalaryHistoryRow,
): EngineWorkerMonth {
  const item = (code: string, amount: number, pensionable = false): PayComponent[] =>
    amount ? [{ code, amount, pensionable, taxable: true }] : [];
  return {
    ...worker,
    terms: {
      ...worker.terms,
      payBasis: 'MONTHLY',
      baseSalary: 0,
      globalOvertimeAmount: 0,
      allowances: [],
      benefits: [],
    },
    inputs: {
      ...worker.inputs,
      workDays: null,
      workHours: null,
      payItems: [
        ...item('BASE_SALARY', num(row.base_salary), true),
        ...item(
          'GLOBAL_OVERTIME',
          num(row.global_additional_hours),
          worker.terms.globalOvertimePensionable,
        ),
        ...item('BONUS', num(row.bonus)),
        ...item('HOLIDAY_GIFT', num(row.gift)),
        ...item('CONVALESCENCE', num(row.recovery)),
        ...item('VACATION_REDEMPTION', num(row.vacation_takeout)),
        ...item('TRAVEL', num(row.travel_and_subsistence)),
      ],
      benefitValues: [],
    },
  };
}

/**
 * What a salary record says was deducted and deposited. A record has no taxable or insurable
 * income, credit points or net-to-pay, so those are not compared.
 */
export function recordedPayslipOfSalaryRow(row: SalaryHistoryRow): RecordedPayslip {
  return {
    incomeTax: num(row.tax_amount),
    nationalInsurance: num(row.social_security_amount_employee),
    health: num(row.health_payment_amount),
    employerNationalInsurance: num(row.social_security_amount_employer),
    pensionEmployee: num(row.pension_employee_amount),
    pensionEmployer: num(row.pension_employer_amount),
    severance: num(row.compensations_employer_amount),
    trainingFundEmployee: num(row.training_fund_employee_amount),
    trainingFundEmployer: num(row.training_fund_employer_amount),
  };
}
