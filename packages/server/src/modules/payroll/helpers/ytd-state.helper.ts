import {
  employerDepositExcess,
  getRules,
  monthsCountedInTaxYear,
  startTaxYear,
} from '@accounter/israeli-payroll';
import {
  walkLeaveBalance,
  type LeaveOpeningBalance,
  type LeaveSalaryRow,
} from '../../salaries/helpers/leave-balance.helper.js';
import type { YearMonth } from './month.helper.js';
import { monthOfDate, monthsOfYear, previousMonth, yearOf } from './month.helper.js';
import { emptyYtdState, trimBlMonths, type YtdState } from './payroll-engine.js';

type Numeric = string | number | null | undefined;

/** The `salaries` columns the year-to-date fallback reads. */
export interface SalaryHistoryRow {
  month: string;
  base_salary: Numeric;
  global_additional_hours: Numeric;
  bonus: Numeric;
  gift: Numeric;
  recovery: Numeric;
  vacation_takeout: Numeric;
  reserve_duty_pay?: Numeric;
  travel_and_subsistence: Numeric;
  tax_amount: Numeric;
  social_security_amount_employee: Numeric;
  social_security_amount_employer: Numeric;
  health_payment_amount: Numeric;
  pension_employee_amount: Numeric;
  pension_employee_percentage?: Numeric;
  pension_employer_amount: Numeric;
  pension_employer_percentage?: Numeric;
  compensations_employer_amount: Numeric;
  training_fund_employee_amount: Numeric;
  training_fund_employee_percentage?: Numeric;
  training_fund_employer_amount: Numeric;
  training_fund_employer_percentage?: Numeric;
  zkufot: Numeric;
  job_percentage?: Numeric;
  hours?: Numeric;
  vacation_days_taken?: Numeric;
  vacation_days_accrued?: Numeric;
  vacation_days_redeemed?: Numeric;
  vacation_days_balance: Numeric;
  sickness_days_taken?: Numeric;
  sickness_days_accrued?: Numeric;
  sickness_days_balance: Numeric;
}

/** A stored payslip of a finalized run: its month and the year-to-date state after it. */
export interface StoredPayslipYtd {
  month: string;
  ytd: YtdState;
}

/** What a salary record cannot say and the worker's facts can. */
export interface HistoryContext {
  /** the worker's start date: the cumulative tax counts months from it */
  startDate?: string | null;
  /**
   * Credit points of a month the calculator did not run. Imported months are taken to have applied
   * the points the worker was entitled to, so the first calculated month does not catch them up.
   */
  creditPointsOfMonth?: (month: YearMonth) => number;
  /**
   * The vacation and sick day history: every salary record of the worker (the year-to-date rows
   * cover 11 months, and a balance is walked from the start of work or the latest known balance),
   * the worker's opening balances, and the work days a week of a month.
   */
  leave?: {
    rows: readonly LeaveSalaryRow[];
    openings: readonly LeaveOpeningBalance[];
    workDaysPerWeekOf?: (month: string) => number;
  };
}

const num = (value: Numeric): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The gross pay of a salary record, as the salary charge ledger sums it. */
export function salaryRowGross(row: SalaryHistoryRow): number {
  return (
    num(row.base_salary) +
    num(row.global_additional_hours) +
    num(row.bonus) +
    num(row.gift) +
    num(row.recovery) +
    num(row.vacation_takeout) +
    num(row.reserve_duty_pay) +
    num(row.travel_and_subsistence)
  );
}

/** The wage a deposit was made on: the amount over its rate, or the base salary without a rate. */
export function depositWage(amount: number, rate: Numeric, fallback: number): number {
  if (!amount) {
    return 0;
  }
  const pct = num(rate);
  return pct > 0 ? round2((amount * 100) / pct) : fallback;
}

/**
 * Adds one month of a salary record (imported from another payroll system, or entered by hand) to
 * a year-to-date state of the same tax year.
 *
 * A salary record holds less than a payslip, so some figures are derived: taxable and insurable
 * income are the gross plus the imputed income (זקיפות); the pension and training-fund wages come
 * from the deposit and its rate; the deposit excesses and credit points are taken to have been
 * applied as the rules give them, so the first calculated month does not catch them up.
 */
export function addSalaryRowToYtd(
  state: YtdState,
  row: SalaryHistoryRow,
  context: HistoryContext = {},
): YtdState {
  const month = row.month as YearMonth;
  const rules = getRules(month, { allowFallbackToLatestYear: true });
  const months = monthsCountedInTaxYear(month, context.startDate);
  const gross = salaryRowGross(row);
  const imputed = num(row.zkufot);
  const income = round2(gross + imputed);
  const base = num(row.base_salary);

  const pensionEmployee = num(row.pension_employee_amount);
  const pensionEmployer = num(row.pension_employer_amount);
  const severance = num(row.compensations_employer_amount);
  const pensionWage = pensionEmployee
    ? depositWage(pensionEmployee, row.pension_employee_percentage, base)
    : depositWage(pensionEmployer, row.pension_employer_percentage, base);
  const trainingEmployee = num(row.training_fund_employee_amount);
  const trainingEmployer = num(row.training_fund_employer_amount);
  const trainingWage = trainingEmployer
    ? depositWage(trainingEmployer, row.training_fund_employer_percentage, base)
    : depositWage(trainingEmployee, row.training_fund_employee_percentage, base);

  const p = rules.pensionTax;
  const excess = (
    current: YtdState['excess']['trainingFund'],
    deposit: number,
    wage: number,
    exemptRate: number,
    monthlyWageCap: number,
  ) =>
    employerDepositExcess({
      method: 'cumulative',
      state: current,
      deposit,
      wage,
      exemptRate,
      monthlyWageCap,
      months,
    }).state;

  const points = context.creditPointsOfMonth?.(month) ?? 0;
  return {
    ...state,
    lastMonth: month,
    payslips: state.payslips + 1,
    gross: round2(state.gross + gross),
    taxableIncome: round2(state.taxableIncome + income),
    insurableIncome: round2(state.insurableIncome + income),
    incomeTax: round2(state.incomeTax + num(row.tax_amount)),
    personalCredit: state.personalCredit + points * rules.incomeTax.creditPointValue,
    creditPointsApplied: Math.round((state.creditPointsApplied + points) * 10_000) / 10_000,
    pensionEmployee: round2(state.pensionEmployee + pensionEmployee),
    pensionEmployer: round2(state.pensionEmployer + pensionEmployer),
    severance: round2(state.severance + severance),
    pensionableWage: round2(state.pensionableWage + pensionWage),
    trainingFundEmployee: round2(state.trainingFundEmployee + trainingEmployee),
    trainingFundEmployer: round2(state.trainingFundEmployer + trainingEmployer),
    trainingFundWage: round2(state.trainingFundWage + trainingWage),
    nationalInsurance: round2(state.nationalInsurance + num(row.social_security_amount_employee)),
    health: round2(state.health + num(row.health_payment_amount)),
    employerNationalInsurance: round2(
      state.employerNationalInsurance + num(row.social_security_amount_employer),
    ),
    excess: {
      trainingFund: excess(
        state.excess.trainingFund,
        trainingEmployer,
        trainingWage,
        p.trainingFundExemptRate,
        p.trainingFundSalaryCapMonthly,
      ),
      employerPension: excess(
        state.excess.employerPension,
        pensionEmployer,
        pensionWage,
        p.employerExemptRate,
        p.employerSalaryCapMonthly,
      ),
      // exempt up to one month's salary a year, capped at the annual ceiling (as the calculator)
      severance: excess(
        state.excess.severance,
        severance,
        pensionWage,
        1 / 12,
        p.severanceCeilingAnnual,
      ),
    },
    blRecentMonths: [
      ...state.blRecentMonths.filter(record => record.month !== month),
      { month, insurableIncome: income },
    ],
    imputedIncome: round2(state.imputedIncome + imputed),
    source: state.source === 'PAYSLIPS' || state.source === 'MIXED' ? 'MIXED' : 'SALARY_RECORDS',
  };
}

/** A state of an earlier tax year carried into `taxYear`: only BL history and balances remain. */
function carryIntoYear(state: YtdState, taxYear: number): YtdState {
  return {
    ...startTaxYear(state, taxYear),
    imputedIncome: 0,
    vacationBalance: state.vacationBalance,
    sickBalance: state.sickBalance,
    source: state.source,
  };
}

/** What is stored of a worker when `month` is calculated: payslips and salary records. */
export interface StoredHistory {
  month: YearMonth;
  payslips: readonly StoredPayslipYtd[];
  salaryRows: readonly SalaryHistoryRow[];
  context?: HistoryContext;
}

/**
 * The months the worker was employed in, in the tax year of `month` and before it, that have neither
 * a payslip nor a salary record. The year-to-date state of `buildYtdState` does not count them.
 */
export function missingMonthsOfYear({
  month,
  payslips,
  salaryRows,
  context,
}: StoredHistory): YearMonth[] {
  const stored = new Set([...payslips, ...salaryRows].map(row => row.month));
  const started = context?.startDate ? monthOfDate(context.startDate) : '';
  return monthsOfYear(yearOf(month)).filter(
    earlier => earlier >= started && earlier < month && !stored.has(earlier),
  );
}

/** The payslip that the year-to-date state of a month continues from: the latest one before it. */
function latestPayslip({ month, payslips }: StoredHistory): StoredPayslipYtd | null {
  let latest: StoredPayslipYtd | null = null;
  for (const payslip of payslips) {
    if (payslip.month < month && (!latest || payslip.month > latest.month)) {
      latest = payslip;
    }
  }
  return latest;
}

/**
 * The month of the payslip that the year-to-date state of `month` continues from, when that payslip
 * counts fewer months than the worker was employed in. A finalized payslip does not change, so a
 * month stored after it stays out of the amounts for the rest of the tax year.
 */
export function incompletePayslipBefore(history: StoredHistory): YearMonth | null {
  const latest = latestPayslip(history);
  if (!latest) {
    return null;
  }
  const month = latest.month as YearMonth;
  return yearOf(month) === yearOf(history.month) &&
    latest.ytd.payslips < monthsCountedInTaxYear(month, history.context?.startDate)
    ? month
    : null;
}

/**
 * The year-to-date state a worker starts `month` with.
 *
 * The latest stored payslip before the month (from a finalized run) carries the state after its
 * month, so it is the starting point: whole when it is of the same tax year, or for its Bituach
 * Leumi history and day balances when it is of an earlier one. Months after it, and every month
 * when there is no payslip, come from the worker's `salaries` rows: history imported from another
 * payroll system, or entered by hand. Rows of an earlier tax year add only to the Bituach Leumi
 * history (a payment is spread over the 11 months before it) and the balances.
 */
export function buildYtdState(params: StoredHistory): YtdState {
  const { month } = params;
  const taxYear = yearOf(month);
  const latest = latestPayslip(params);

  let state: YtdState;
  if (latest) {
    const stored: YtdState = {
      ...emptyYtdState(latest.ytd.taxYear),
      ...latest.ytd,
      source: 'PAYSLIPS',
    };
    state = stored.taxYear === taxYear ? stored : carryIntoYear(stored, taxYear);
  } else {
    state = emptyYtdState(taxYear);
  }

  const covered = latest?.month ?? '';
  const rows = params.salaryRows
    .filter(row => row.month < month && row.month > covered)
    .sort((a, b) => a.month.localeCompare(b.month));
  for (const row of rows) {
    if (row.month.startsWith(`${taxYear}-`)) {
      state = addSalaryRowToYtd(state, row, params.context);
      continue;
    }
    const income = round2(salaryRowGross(row) + num(row.zkufot));
    state = {
      ...state,
      blRecentMonths: [
        ...state.blRecentMonths.filter(record => record.month !== row.month),
        { month: row.month as YearMonth, insurableIncome: income },
      ],
    };
  }
  return {
    ...state,
    blRecentMonths: trimBlMonths(state.blRecentMonths, month),
    ...leaveBalancesBefore(month, latest, params.salaryRows, params.context),
  };
}

const toLeaveRow = (row: SalaryHistoryRow): LeaveSalaryRow => ({
  ...row,
  vacation_days_taken: row.vacation_days_taken,
  vacation_days_accrued: row.vacation_days_accrued,
  vacation_days_redeemed: row.vacation_days_redeemed,
  sickness_days_taken: row.sickness_days_taken,
  sickness_days_accrued: row.sickness_days_accrued,
});

/**
 * The vacation and sick balances a worker starts `month` with, from the shared leave model
 * (`walkLeaveBalance`): the latest known balance (a salary record with one, an opening balance, the
 * latest stored payslip, or the start of work), then each month's accrual less days taken.
 * Unknown (null) when no balance can be established: an imported month with no leave taken is
 * never read as a balance of 0.
 */
function leaveBalancesBefore(
  month: YearMonth,
  latestPayslip: StoredPayslipYtd | null,
  salaryRows: readonly SalaryHistoryRow[],
  context: HistoryContext = {},
): { vacationBalance: number | null; sickBalance: number | null } {
  const rows = context.leave?.rows ?? salaryRows.map(toLeaveRow);
  const openings: LeaveOpeningBalance[] = [...(context.leave?.openings ?? [])];
  if (latestPayslip) {
    openings.push({
      as_of_month: latestPayslip.month,
      vacation_days: latestPayslip.ytd.vacationBalance,
      sickness_days: latestPayslip.ytd.sickBalance,
    });
  }
  // Without the worker's start date the walk cannot start from the start of work, only from a
  // known balance: a start date long before any record makes sure of that.
  const startDate = context.startDate ?? '1900-01-01';
  const input = {
    startDate,
    throughMonth: previousMonth(month),
    rows: rows.filter(row => row.month < month),
    openings,
    workDaysPerWeekOf: context.leave?.workDaysPerWeekOf,
  };
  return {
    vacationBalance: walkLeaveBalance('VACATION', input).balance,
    sickBalance: walkLeaveBalance('SICK', input).balance,
  };
}
