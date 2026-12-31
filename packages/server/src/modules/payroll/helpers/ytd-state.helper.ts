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
import {
  emptyYtdState,
  trimBlMonths,
  type PayslipResult,
  type YtdState,
} from './payroll-engine.js';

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
  pension_fund_id?: string | null;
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

/**
 * A payslip of a finalized run, as stored. One stored before the state kept `countedMonths` lacks
 * the list: read it through `countedMonthsOf`.
 */
export type StoredPayslip = Pick<PayslipResult, 'month' | 'imputedIncome' | 'engine'> & {
  ytd: Omit<YtdState, 'countedMonths'> & { countedMonths?: YearMonth[] };
};

/** A month as it is stored: its payslip or, when it has none, its salary record. */
type StoredMonth = StoredPayslip | SalaryHistoryRow;

const isPayslip = (stored: StoredMonth): stored is StoredPayslip => 'engine' in stored;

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

/** The year-to-date amounts that are the sum of the months', to the agora. */
const SUMMED_AMOUNTS = [
  'gross',
  'taxableIncome',
  'imputedIncome',
  'insurableIncome',
  'reserveDutyPay',
  'coordinationIncome',
  'coordinationTax',
  'incomeTax',
  'pensionEmployee',
  'pensionEmployer',
  'severance',
  'disability',
  'pensionableWage',
  'trainingFundEmployee',
  'trainingFundEmployer',
  'trainingFundWage',
  'nationalInsurance',
  'health',
  'employerNationalInsurance',
] as const satisfies readonly (keyof YtdState)[];

type SummedAmounts = Partial<Record<(typeof SUMMED_AMOUNTS)[number], number>>;

/** What one month adds to the year-to-date amounts. */
interface MonthAmounts extends SummedAmounts {
  creditPoints: number;
  excess: YtdState['excess'];
}

const lawOf = (month: YearMonth) => getRules(month, { allowFallbackToLatestYear: true });

/** The amounts of a payslip's own month, apart from another employer's: see `amountsByMonth`. */
function payslipAmounts({ engine, imputedIncome }: StoredPayslip): SummedAmounts {
  const { pension, trainingFund, bituachLeumi } = engine;
  return {
    gross: engine.gross,
    taxableIncome: engine.taxableIncome,
    imputedIncome,
    insurableIncome: engine.insurableIncome,
    reserveDutyPay: engine.reserveDutyPay,
    incomeTax: engine.incomeTax.amount,
    pensionEmployee: pension.employee,
    pensionEmployer: pension.employer,
    severance: pension.severance,
    disability: pension.disability,
    pensionableWage: pension.wage,
    trainingFundEmployee: trainingFund.employee,
    trainingFundEmployer: trainingFund.employer,
    trainingFundWage: trainingFund.wage,
    nationalInsurance: bituachLeumi.nationalInsurance,
    health: bituachLeumi.health,
    employerNationalInsurance: bituachLeumi.employer,
  };
}

/** The taxable and insurable income of a salary record: its gross and imputed income (זקיפות). */
const salaryRowIncome = (row: SalaryHistoryRow) => round2(salaryRowGross(row) + num(row.zkufot));

/**
 * The amounts of a salary record: a month imported from another payroll system, or entered by hand.
 * It holds less than a payslip, so the pension and training-fund wages are derived from the
 * deposits and their rates.
 */
function salaryRowAmounts(row: SalaryHistoryRow): SummedAmounts {
  const base = num(row.base_salary);
  const pensionEmployee = num(row.pension_employee_amount);
  const pensionEmployer = num(row.pension_employer_amount);
  const trainingFundEmployee = num(row.training_fund_employee_amount);
  const trainingFundEmployer = num(row.training_fund_employer_amount);
  return {
    gross: salaryRowGross(row),
    taxableIncome: salaryRowIncome(row),
    imputedIncome: num(row.zkufot),
    insurableIncome: salaryRowIncome(row),
    incomeTax: num(row.tax_amount),
    pensionEmployee,
    pensionEmployer,
    severance: num(row.compensations_employer_amount),
    pensionableWage: pensionEmployee
      ? depositWage(pensionEmployee, row.pension_employee_percentage, base)
      : depositWage(pensionEmployer, row.pension_employer_percentage, base),
    trainingFundEmployee,
    trainingFundEmployer,
    trainingFundWage: trainingFundEmployer
      ? depositWage(trainingFundEmployer, row.training_fund_employer_percentage, base)
      : depositWage(trainingFundEmployee, row.training_fund_employee_percentage, base),
    nationalInsurance: num(row.social_security_amount_employee),
    health: num(row.health_payment_amount),
    employerNationalInsurance: num(row.social_security_amount_employer),
  };
}

/** Whether a month paid nothing, as in unpaid leave. */
const isUnpaid = (stored: StoredMonth): boolean =>
  isPayslip(stored)
    ? !stored.engine.gross && stored.engine.insurableIncome <= 0
    : !salaryRowGross(stored) && !num(stored.zkufot);

/** The employer deposits of a month that are taxed above a ceiling, with the ceilings of the law. */
function cappedDeposits(month: YearMonth, own: SummedAmounts) {
  const { pensionTax } = lawOf(month);
  const pensionWage = own.pensionableWage ?? 0;
  return {
    trainingFund: {
      deposit: own.trainingFundEmployer ?? 0,
      wage: own.trainingFundWage ?? 0,
      exemptRate: pensionTax.trainingFundExemptRate,
      monthlyWageCap: pensionTax.trainingFundSalaryCapMonthly,
    },
    employerPension: {
      deposit: (own.pensionEmployer ?? 0) + (own.disability ?? 0),
      wage: pensionWage,
      exemptRate: pensionTax.employerExemptRate,
      monthlyWageCap: pensionTax.employerSalaryCapMonthly,
    },
    // exempt up to one month's salary a year, capped at the annual ceiling (as the calculator)
    severance: {
      deposit: own.severance ?? 0,
      wage: pensionWage,
      exemptRate: 1 / 12,
      monthlyWageCap: pensionTax.severanceCeilingAnnual,
    },
  };
}

const DEPOSIT_KINDS = ['trainingFund', 'employerPension', 'severance'] as const;

const noExcess = (): YtdState['excess'] => ({
  trainingFund: { deposits: 0, exemptBase: 0, booked: 0 },
  employerPension: { deposits: 0, exemptBase: 0, booked: 0 },
  severance: { deposits: 0, exemptBase: 0, booked: 0 },
});

/**
 * What each of `months`, stored months of one tax year, oldest first, adds to the year-to-date
 * amounts.
 *
 * A payslip says what it taxed of the employer's deposits and which credit points it applied. A
 * salary record does not, so it is taken to have applied what the rules give in a year with all of
 * `months` counted in time, and the first calculated month does not catch it up. Only a record with
 * neither pay nor a deposit is taken to have taxed none.
 */
function amountsByMonth(
  months: readonly StoredMonth[],
  context: HistoryContext | undefined,
): Map<string, MonthAmounts> {
  const byMonth = new Map<string, MonthAmounts>();
  const inTime = noExcess();
  for (const stored of months) {
    const month = stored.month as YearMonth;
    const own = isPayslip(stored) ? payslipAmounts(stored) : salaryRowAmounts(stored);
    const deposits = cappedDeposits(month, own);
    const excess = noExcess();
    for (const kind of DEPOSIT_KINDS) {
      const { deposit, wage, exemptRate } = deposits[kind];
      if (!isPayslip(stored) && isUnpaid(stored) && !deposit) {
        continue;
      }
      const { benefit, state } = employerDepositExcess({
        method: 'cumulative',
        state: inTime[kind],
        months: monthsCountedInTaxYear(month, context?.startDate),
        ...deposits[kind],
      });
      inTime[kind] = state;
      excess[kind] = {
        deposits: deposit,
        exemptBase: exemptRate * wage,
        booked: isPayslip(stored) ? stored.engine.imputed[kind] : benefit,
      };
    }
    if (!isPayslip(stored)) {
      const creditPoints = context?.creditPointsOfMonth?.(month) ?? 0;
      byMonth.set(month, { ...own, excess, creditPoints });
      continue;
    }
    // What another employer paid and withheld is only in the year-to-date amounts of a payslip: its
    // own month's is what the other months it counts do not explain.
    const others = countedMonthsOf(stored).flatMap(counted => byMonth.get(counted) ?? []);
    const ownOf = (amount: 'coordinationIncome' | 'coordinationTax') =>
      others.reduce((left, other) => left - (other[amount] ?? 0), stored.ytd[amount]);
    byMonth.set(month, {
      ...own,
      excess,
      creditPoints: stored.engine.creditPoints.points,
      coordinationIncome: ownOf('coordinationIncome'),
      coordinationTax: ownOf('coordinationTax'),
    });
  }
  return byMonth;
}

/** Adds a stored month of the tax year to a year-to-date state. */
function addMonth(state: YtdState, stored: StoredMonth, own: MonthAmounts): YtdState {
  const month = stored.month as YearMonth;
  const next: YtdState = {
    ...state,
    lastMonth: state.lastMonth && state.lastMonth > month ? state.lastMonth : month,
    payslips: state.payslips + 1,
    countedMonths: [...state.countedMonths, month].sort(),
    personalCredit:
      state.personalCredit + own.creditPoints * lawOf(month).incomeTax.creditPointValue,
    creditPointsApplied:
      Math.round((state.creditPointsApplied + own.creditPoints) * 10_000) / 10_000,
    excess: { ...state.excess },
  };
  if (!isPayslip(stored)) {
    next.source =
      state.source === 'PAYSLIPS' || state.source === 'MIXED' ? 'MIXED' : 'SALARY_RECORDS';
  }
  for (const amount of SUMMED_AMOUNTS) {
    next[amount] = round2(state[amount] + (own[amount] ?? 0));
  }
  for (const kind of DEPOSIT_KINDS) {
    const before = state.excess[kind];
    next.excess[kind] = {
      deposits: before.deposits + own.excess[kind].deposits,
      exemptBase: before.exemptBase + own.excess[kind].exemptBase,
      booked: before.booked + own.excess[kind].booked,
    };
  }
  return next;
}

/** A state of an earlier tax year carried into `taxYear`: only BL history and balances remain. */
function carryIntoYear(state: YtdState, taxYear: number): YtdState {
  return {
    ...startTaxYear(state, taxYear),
    imputedIncome: 0,
    vacationBalance: state.vacationBalance,
    sickBalance: state.sickBalance,
    countedMonths: [],
    source: state.source,
  };
}

/** What is stored of a worker when `month` is calculated: payslips and salary records. */
export interface StoredHistory {
  month: YearMonth;
  payslips: readonly StoredPayslip[];
  salaryRows: readonly SalaryHistoryRow[];
  context?: HistoryContext;
}

/** The months of the tax year before `month` that the worker was employed in. */
function employedMonthsBefore(month: YearMonth, startDate?: string | null): YearMonth[] {
  const started = startDate ? monthOfDate(startDate) : '';
  return monthsOfYear(yearOf(month)).filter(earlier => earlier >= started && earlier < month);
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
  return employedMonthsBefore(month, context?.startDate).filter(earlier => !stored.has(earlier));
}

/** The payslip that the year-to-date state of a month continues from: the latest one before it. */
function latestPayslip({ month, payslips }: StoredHistory): StoredPayslip | null {
  let latest: StoredPayslip | null = null;
  for (const payslip of payslips) {
    if (payslip.month < month && (!latest || payslip.month > latest.month)) {
      latest = payslip;
    }
  }
  return latest;
}

/** Every month stored before `month`, oldest first. */
function storedMonths({ month, payslips, salaryRows }: StoredHistory): StoredMonth[] {
  // finalizing a run writes salary records too: the payslip says more
  const byMonth = new Map<string, StoredMonth>(salaryRows.map(row => [row.month, row]));
  for (const payslip of payslips) {
    byMonth.set(payslip.month, payslip);
  }
  return [...byMonth.values()]
    .filter(stored => stored.month < month)
    .sort((a, b) => a.month.localeCompare(b.month));
}

const storedMonthsOfYear = (history: StoredHistory): StoredMonth[] =>
  storedMonths(history).filter(
    stored => yearOf(stored.month as YearMonth) === yearOf(history.month),
  );

/**
 * The months of its tax year that the year-to-date amounts of a payslip count, its own included.
 *
 * A payslip stored before the list was kept has only their number, and its Bituach Leumi history
 * has the months: each month counted is there, after any that were only assumed (to spread a bonus
 * over). That history goes back ten months, so only December's can lack one: January.
 */
export function countedMonthsOf({ month, ytd }: StoredPayslip): YearMonth[] {
  if (ytd.countedMonths) {
    return ytd.countedMonths;
  }
  const earlier = ytd.payslips - 1;
  const months = monthsOfYear(yearOf(month));
  const known = months.filter(
    candidate => candidate < month && ytd.blRecentMonths.some(record => record.month === candidate),
  );
  const counted = known.slice(Math.max(0, known.length - earlier));
  return [...(counted.length < earlier ? [months[0]] : []), ...counted, month];
}

/**
 * The months of the tax year, from the start of work to a payslip, that its year-to-date amounts
 * leave out: nothing was stored of them when it was calculated.
 */
export function monthsLeftOutBy(payslip: StoredPayslip, startDate?: string | null): YearMonth[] {
  const counted = countedMonthsOf(payslip);
  return employedMonthsBefore(payslip.month, startDate).filter(month => !counted.includes(month));
}

/** What the stored months of the tax year change in the amounts of the latest payslip. */
interface ChangesSinceLatest {
  /** the months it does not count, oldest first, with what each adds */
  uncounted: { stored: StoredMonth; own: MonthAmounts }[];
  /**
   * How much more the salary records it counts have taxed of the deposits, by the months known now:
   * what a record is taken to have taxed depends on the months before it, also one stored late.
   */
  booked: Record<(typeof DEPOSIT_KINDS)[number], number>;
}

function changesSinceLatest(history: StoredHistory): ChangesSinceLatest {
  const { month, payslips, context } = history;
  const latest = latestPayslip(history);
  const countedByLatest: string[] = latest ? countedMonthsOf(latest) : [];
  const stored = storedMonthsOfYear(history);
  const counted = stored.filter(each => countedByLatest.includes(each.month));
  const amounts = amountsByMonth(stored, context);
  const amountsThen = amountsByMonth(counted, context);

  const booked = { trainingFund: 0, employerPension: 0, severance: 0 };
  for (const [each, then] of amountsThen) {
    for (const kind of DEPOSIT_KINDS) {
      booked[kind] += amounts.get(each)!.excess[kind].booked - then.excess[kind].booked;
    }
  }
  // With Form 101 facts a payslip applies the credit points of the whole year until then, less
  // those applied before it. So it already took the points of a month it leaves out.
  const pointsTaken = new Set<string>(
    payslips
      .filter(
        payslip => payslip.month < month && payslip.engine.creditPoints.entitlement !== undefined,
      )
      .flatMap(payslip => monthsLeftOutBy(payslip)),
  );
  const uncounted = stored
    .filter(each => !amountsThen.has(each.month))
    .map(each => {
      const own = amounts.get(each.month)!;
      return { stored: each, own: pointsTaken.has(each.month) ? { ...own, creditPoints: 0 } : own };
    });
  return { uncounted, booked };
}

/** Whether a month adds anything to the year-to-date amounts: one of unpaid leave does not. */
const addsAmounts = (own: MonthAmounts): boolean =>
  !!own.creditPoints ||
  SUMMED_AMOUNTS.some(amount => own[amount]) ||
  DEPOSIT_KINDS.some(kind => own.excess[kind].deposits || own.excess[kind].booked);

/**
 * The months of the tax year that the payslip of `month` makes up for: stored only after a payslip
 * of a later month was finalized without them. A month that adds nothing to the amounts is not
 * listed.
 */
export function lateMonthsOfYear(history: StoredHistory): YearMonth[] {
  const latest = latestPayslip(history);
  return latest
    ? changesSinceLatest(history)
        .uncounted.filter(({ stored, own }) => stored.month < latest.month && addsAmounts(own))
        .map(({ stored }) => stored.month as YearMonth)
    : [];
}

/** What a payslip that makes up for late months says about it. */
export function lateMonthsWarning(months: readonly YearMonth[]): string {
  return `This payslip makes up for ${months.join(', ')}, which a finalized payslip of a later month was calculated without. Its income tax and taxable benefits can differ from a regular month's.`;
}

/**
 * The Bituach Leumi history before `month`, which a bonus is spread over: the income reported for
 * each stored month, with the shares of later bonuses that were reported for it. The order in which
 * the months were stored does not matter. A month that is not stored is as the first payslip that
 * has it assumed it.
 */
function bituachLeumiMonths(history: StoredHistory): YtdState['blRecentMonths'] {
  const records = new Map<string, YtdState['blRecentMonths'][number]>();
  for (const stored of storedMonths(history)) {
    // a full month not worked is not one a bonus is spread over
    const unpaid = isUnpaid(stored) ? { worked: false } : {};
    if (!isPayslip(stored)) {
      const { month } = stored;
      records.set(month, { month, insurableIncome: salaryRowIncome(stored), ...unpaid });
      continue;
    }
    for (const { month, amount } of stored.engine.bituachLeumi.attributions) {
      const record = records.get(month);
      if (record) {
        const insurableIncome = round2(record.insurableIncome + amount);
        records.set(month, { ...record, insurableIncome });
      }
    }
    for (const record of stored.ytd.blRecentMonths) {
      if (!records.has(record.month)) {
        records.set(
          record.month,
          record.month === stored.month ? { ...record, ...unpaid } : record,
        );
      }
    }
  }
  return trimBlMonths([...records.values()], history.month);
}

/**
 * The year-to-date state a worker starts `month` with.
 *
 * The latest stored payslip before the month (from a finalized run) carries the state after its
 * month, so it is the starting point: whole when it is of the same tax year, or for its day
 * balances when it is of an earlier one. Every stored month of the tax year that it does not count
 * is added to it:
 *
 * - the months after it, from the worker's `salaries` rows: history imported from another payroll
 *   system, or entered by hand. Without a payslip, that is every month;
 * - the months before it that were stored only after it was finalized. That payslip does not change,
 *   so the next one makes up for what it left out, and the tax year ends as if every month had been
 *   counted in time.
 */
export function buildYtdState(history: StoredHistory): YtdState {
  const { month, context } = history;
  const taxYear = yearOf(month);
  const latest = latestPayslip(history);

  let state = emptyYtdState(taxYear);
  if (latest) {
    const stored: YtdState = {
      ...emptyYtdState(latest.ytd.taxYear),
      ...latest.ytd,
      countedMonths: countedMonthsOf(latest),
      source: 'PAYSLIPS',
    };
    state = stored.taxYear === taxYear ? stored : carryIntoYear(stored, taxYear);
  }

  const { uncounted, booked } = changesSinceLatest(history);
  for (const { stored, own } of uncounted) {
    state = addMonth(state, stored, own);
  }
  const excess = { ...state.excess };
  for (const kind of DEPOSIT_KINDS) {
    excess[kind] = { ...excess[kind], booked: excess[kind].booked + booked[kind] };
  }
  return {
    ...state,
    excess,
    blRecentMonths: bituachLeumiMonths(history),
    ...leaveBalancesBefore(month, latest, history.salaryRows, context),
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
  latestPayslip: StoredPayslip | null,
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
