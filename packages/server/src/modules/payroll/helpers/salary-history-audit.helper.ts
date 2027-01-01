import type { RecordedPayslip } from '@accounter/israeli-payroll';
import { isEmployedInMonth, nextMonth, yearOf } from './month.helper.js';
import type { AuditFinding, EngineWorkerMonth, PayComponent } from './payroll-engine.js';
import {
  countedMonthsOf,
  monthsLeftOutBy,
  type SalaryHistoryRow,
  type StoredPayslip,
} from './ytd-state.helper.js';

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
        ...item('RESERVE_DUTY_PAY', num(row.reserve_duty_pay)),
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

/** A salary record as the copied-month check compares it. */
export interface ComparedSalaryRow extends SalaryHistoryRow {
  employee_id: string;
  direct_payment_amount?: Numeric;
  work_days?: Numeric;
  reserve_duty_pay?: Numeric;
  voluntary_deductions?: Numeric;
}

const COMPARED_FIELDS = [
  'direct_payment_amount',
  'base_salary',
  'global_additional_hours',
  'bonus',
  'gift',
  'recovery',
  'vacation_takeout',
  'reserve_duty_pay',
  'travel_and_subsistence',
  'voluntary_deductions',
  'tax_amount',
  'social_security_amount_employee',
  'social_security_amount_employer',
  'health_payment_amount',
  'pension_employee_amount',
  'pension_employer_amount',
  'compensations_employer_amount',
  'training_fund_employee_amount',
  'training_fund_employer_amount',
  'zkufot',
  'work_days',
  'vacation_days_taken',
  'sickness_days_taken',
] as const satisfies readonly (keyof ComparedSalaryRow)[];

/** Amounts that seldom repeat from one month to the next: one of them repeating is a tell. */
const ONE_OFF_FIELDS = [
  'bonus',
  'gift',
  'recovery',
  'vacation_takeout',
  'reserve_duty_pay',
  'voluntary_deductions',
  'vacation_days_taken',
  'sickness_days_taken',
] as const satisfies readonly (keyof ComparedSalaryRow)[];

/**
 * Months whose salary records repeat the previous month's, field for field: a month entered by
 * copying the one before and never corrected from its payslips. Every record of both months must
 * match, for the same employees. Fixed salaries can repeat for real, so a month is flagged only
 * when it has three or more employees, or when a one-off amount (a gift, convalescence pay, days
 * of vacation or sickness) repeats too.
 *
 * `months` are the months to check, in order; `recordsByMonth` holds the records of each month
 * that is not covered by a finalized payroll run.
 */
export function copiedSalaryMonthFindings(
  months: readonly string[],
  recordsByMonth: ReadonlyMap<string, readonly ComparedSalaryRow[]>,
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  for (let index = 1; index < months.length; index++) {
    const month = months[index];
    const previous = months[index - 1];
    const current = recordsByMonth.get(month) ?? [];
    const before = new Map(
      (recordsByMonth.get(previous) ?? []).map(row => [row.employee_id, row] as const),
    );
    if (!current.length || current.length !== before.size) {
      continue;
    }
    const identical = current.every(row => {
      const other = before.get(row.employee_id);
      return !!other && COMPARED_FIELDS.every(field => num(row[field]) === num(other[field]));
    });
    if (!identical) {
      continue;
    }
    const oneOff = current.some(row => ONE_OFF_FIELDS.some(field => num(row[field]) !== 0));
    if (current.length < 3 && !oneOff) {
      continue;
    }
    for (const row of current) {
      findings.push({
        workerId: row.employee_id,
        month: month as AuditFinding['month'],
        code: 'SALARY_RECORDS_COPIED',
        severity: 'WARNING',
        message: `Every salary record of ${month} is identical to ${previous}: the month may have been copied from the one before instead of entered from its payslips`,
      });
    }
  }
  return findings;
}

/** The finalized payslips of a worker, of the audited months and of any other. */
export interface PayslipsOfWorker {
  workerId: string;
  startDate: string;
  endDate: string | null;
  payslips: readonly StoredPayslip[];
}

/**
 * Finalized payslips of the audited months whose year-to-date amounts leave out an earlier month of
 * the tax year, because nothing was stored of it when they were calculated. A finalized payslip
 * does not change: a later one of the year makes up for it, once the month is stored. The finding
 * names that payslip, or warns that there is none yet.
 */
export function incompleteYtdFindings(
  { workerId, startDate, endDate, payslips }: PayslipsOfWorker,
  months: readonly string[],
): AuditFinding[] {
  const inOrder = [...payslips].sort((a, b) => a.month.localeCompare(b.month));
  return inOrder.flatMap(payslip => {
    const { month } = payslip;
    const leftOut = months.includes(month) ? monthsLeftOutBy(payslip, startDate) : [];
    if (!leftOut.length) {
      return [];
    }
    const missing = leftOut.join(', ');
    // the months a payslip counts are those of its own tax year
    const madeUpBy = inOrder.find(
      later => later.month > month && leftOut.every(out => countedMonthsOf(later).includes(out)),
    );
    const next = nextMonth(month);
    const isLastOfYear =
      yearOf(next) > yearOf(month) || !isEmployedInMonth(startDate, endDate, next);
    let message = `The finalized payslip of ${month} was calculated without any record of ${missing}, so its year-to-date amounts are incomplete. The next payslip of the tax year makes up for it once the missing payroll is stored.`;
    if (madeUpBy) {
      message = `The finalized payslip of ${month} was calculated without any record of ${missing}, so its year-to-date amounts are incomplete. The payslip of ${madeUpBy.month} makes up for it.`;
    } else if (isLastOfYear) {
      message = `The finalized payslip of ${month} was calculated without any record of ${missing}, so its year-to-date amounts are incomplete. No payslip of the tax year comes after it to make up for that.`;
    }
    return [
      {
        workerId,
        month,
        code: 'YTD_MONTH_MISSING',
        severity: madeUpBy ? ('INFO' as const) : ('WARNING' as const),
        message,
      },
    ];
  });
}
