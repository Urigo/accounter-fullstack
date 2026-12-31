import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { addMonths, type YearMonth } from '@accounter/israeli-payroll';
import { AVERAGE_MONTHLY_WORK_DAYS } from '../../../shared/constants.js';
import { endOfTimelessYear, getTimelessDateYear } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import type {
  IGetFundAccountsByWorkerIdsResult,
  IGetTermsByWorkerIdsResult,
} from '../../payroll/__generated__/employee-facts.types.js';
import { salaryRowGross } from '../../payroll/helpers/ytd-state.helper.js';
import { EmployeeFactsProvider } from '../../payroll/providers/employee-facts.provider.js';
import {
  describeLeaveIssue,
  rowJobShare,
  walkLeaveBalance,
  workDaysPerWeekFromTerms,
  type LeaveAnchor,
  type LeaveOpeningBalance,
  type LeaveSalaryRow,
} from '../../salaries/helpers/leave-balance.helper.js';
import { EmployeesProvider } from '../../salaries/providers/employees.provider.js';
import { LeaveBalancesProvider } from '../../salaries/providers/leave-balances.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import type { IGetSalaryRecordsByDatesResult } from '../../salaries/types.js';
import { LedgerProvider } from '../providers/ledger.provider.js';
import { isYearEndEstimate } from './year-end-estimate.helper.js';

/** Working days in a month for the daily wage of a 5-day week, when the business sets none. */
export const DEFAULT_DIVISOR_FIVE_DAY_WEEK = AVERAGE_MONTHLY_WORK_DAYS;
/** Working days in a month for the daily wage of a 6-day week, when the business sets none. */
export const DEFAULT_DIVISOR_SIX_DAY_WEEK = 25;
/** The full-time week, in hours: an hourly worker's full day is this over the days of the week. */
export const FULL_TIME_WEEKLY_HOURS = 42;

/** The business's vacation reserve settings (admin context); null keeps the default. */
export interface VacationReserveSettings {
  divisorFiveDayWeek: number | null;
  divisorSixDayWeek: number | null;
  /** Add the employer costs on vacation pay. Off: the provision is the vacation pay alone. */
  includeEmployerCosts: boolean;
  /** Percent of the vacation pay, for every employee, when included. Null or 0: derived per employee. */
  employerCostRate: number | null;
}

/** What a line carries when the business has not turned employer costs on. */
const EMPLOYER_COSTS_OFF = {
  rate: 0,
  basis: 'employer costs not included (turn on vacationReserveIncludeEmployerCosts to add them)',
  warnings: [] as string[],
};

/**
 * Working days in a month that a monthly wage is divided by: the business's setting for the
 * employee's week, else 21.67 for a 5-day week and 25 for a 6-day week. A balance is counted in
 * the working days of the employee's week, so the wage is divided by the same week.
 */
export function monthlyWorkDays(
  workDaysPerWeek: number,
  settings?: Pick<VacationReserveSettings, 'divisorFiveDayWeek' | 'divisorSixDayWeek'>,
): number {
  return workDaysPerWeek >= 6
    ? (settings?.divisorSixDayWeek ?? DEFAULT_DIVISOR_SIX_DAY_WEEK)
    : (settings?.divisorFiveDayWeek ?? DEFAULT_DIVISOR_FIVE_DAY_WEEK);
}

export interface VacationReserveLineProto {
  id: string;
  employeeId: string;
  anchor: LeaveAnchor | null;
  monthsWalked: number;
  accrued: number;
  taken: number;
  redeemed: number;
  /** Year-end vacation balance in full working days; null when it cannot be known. */
  days: number | null;
  workDaysPerWeek: number;
  /**
   * The month of the salary record the wage is checked against: December of the year, or while the
   * year is running the latest month with one.
   */
  wageMonth: string | null;
  /** A full-time day's wage; null when it cannot be calculated. */
  dailyWage: number | null;
  dailyWageBasis: string | null;
  /** Days × daily wage, before employer costs; null when it cannot be calculated. */
  vacationPay: number | null;
  /** Employer costs on the vacation pay, in percent; null when they cannot be calculated. */
  employerCostRate: number | null;
  employerCostBasis: string | null;
  /** Vacation pay × the employer cost rate. */
  employerCosts: number | null;
  /** The provision: vacation pay plus employer costs, never below 0. Null when it cannot be calculated. */
  amount: number | null;
  problems: string[];
  warnings: string[];
}

export interface VacationReserveScheduleProto {
  id: string;
  year: number;
  lines: VacationReserveLineProto[];
  /** The reserve at year end: the sum of the lines. Null when any line has a problem. */
  totalReserve: number | null;
  /** The reserve booked before the year end. */
  previousReserve: number;
  /** What the year's charge books: total less previous. Null when the total is. */
  change: number | null;
}

type SalaryRow = IGetSalaryRecordsByDatesResult;
type TermsVersion = Pick<
  IGetTermsByWorkerIdsResult,
  'effective_from' | 'base_salary' | 'global_overtime_amount' | 'job_percentage' | 'pay_basis'
>;

const num = (value: string | number | null | undefined): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const round2 = (value: number) => Math.round(value * 100) / 100;

/** The version of effective-dated rows (YYYY-MM or YYYY-MM-DD `effective_from`) in force in a month. */
function versionInMonth<T extends { effective_from: string }>(
  versions: readonly T[],
  month: string,
): T | null {
  let current: T | null = null;
  for (const version of versions) {
    const from = version.effective_from.slice(0, 7);
    if (from <= month && (!current || from > current.effective_from.slice(0, 7))) {
      current = version;
    }
  }
  return current;
}

/** Pay per hour over salary records: Σ(rate × hours) / Σ hours; null without hours. */
export function averageHourlyRate(rows: readonly SalaryRow[]): number | null {
  let pay = 0;
  let hours = 0;
  for (const row of rows) {
    const rate = num(row.hourly_rate);
    const worked = num(row.hours);
    if (rate > 0 && worked > 0) {
      pay += rate * worked;
      hours += worked;
    }
  }
  return hours > 0 ? pay / hours : null;
}

type WageResult = { dailyWage: number; basis: string; warnings: string[] } | { problem: string };

/**
 * The daily wage of a full-time day at the end of `year` (the balance accrues by job share, so a
 * part-timer is valued at a full-time day and job share is applied once).
 *
 * The employee must have a salary record for December of the year: no earlier month stands in
 * for it, since a missing December means payroll is not complete.
 * While the year is running there is no such record yet: the caller names the latest month that has
 * one (`wageMonth`), and the wage is an estimate from it, read as December's is below.
 * - Hourly (job percentage 0 in December, or hourly employment terms): the higher of the average
 *   hourly pay of the last 3 months and of the year (Annual Leave Law, section 10), times a full
 *   day of a 42-hour week. The hourly rate of the terms is used only when no month has hours.
 * - Monthly: the regular monthly pay, base salary plus global overtime, over the job share, over
 *   the month's working days. Bonuses, gifts, recovery pay and expenses are not regular pay. With
 *   monthly employment terms in force in December, the higher of the terms and the December record
 *   is taken: December may be prorated (a hire of the month, unpaid days, unpaid or maternity
 *   leave), and the terms are the wage the days will be paid at.
 */
export function vacationDailyWage(params: {
  year: number;
  /** YYYY-MM of the salary record to value by; December of the year when left out. */
  wageMonth?: string;
  /** The employee's salary records of the year (of `wageMonth`'s year, when given). */
  rows: readonly SalaryRow[];
  /** The employee's employment terms versions. */
  terms: readonly TermsVersion[];
  workDaysPerWeek: number;
  settings?: Pick<VacationReserveSettings, 'divisorFiveDayWeek' | 'divisorSixDayWeek'>;
}): WageResult {
  const { rows, workDaysPerWeek, settings } = params;
  const december = params.wageMonth ?? `${params.year}-12`;
  const year = Number(december.slice(0, 4));
  const decemberRow = rows.find(row => row.month.slice(0, 7) === december);
  if (!decemberRow) {
    return {
      problem: `no salary record for ${december}: the daily wage is checked against the December salary record`,
    };
  }
  const terms = versionInMonth(params.terms, `${params.year}-12`);
  const divisor = monthlyWorkDays(workDaysPerWeek, settings);
  const termsShare = terms ? num(terms.job_percentage) / 100 : 0;

  const decemberPercentage = Number(decemberRow.job_percentage);
  const hourly =
    terms?.pay_basis === 'HOURLY' ||
    !Number.isFinite(decemberPercentage) ||
    decemberPercentage <= 0;
  if (hourly) {
    // a day of the 5- or 6-day week the balance is counted in, as the accrual and the divisor
    const hoursPerDay = round2(FULL_TIME_WEEKLY_HOURS / (workDaysPerWeek >= 6 ? 6 : 5));
    const lastThreeFrom = addMonths(december as YearMonth, -2);
    const lastThree = averageHourlyRate(rows.filter(row => row.month.slice(0, 7) >= lastThreeFrom));
    const wholeYear = averageHourlyRate(rows);
    const rate = Math.max(lastThree ?? 0, wholeYear ?? 0);
    if (rate > 0) {
      const which = (lastThree ?? 0) >= (wholeYear ?? 0) ? 'last 3 months' : 'year';
      return {
        dailyWage: rate * hoursPerDay,
        basis: `average hourly pay of the ${which} ${round2(rate)} (the higher of the last 3 months and the year) × ${hoursPerDay} hours a day`,
        warnings: [],
      };
    }
    if (terms?.pay_basis === 'HOURLY' && num(terms.base_salary) > 0) {
      return {
        dailyWage: num(terms.base_salary) * hoursPerDay,
        basis: `hourly rate of the employment terms from ${terms.effective_from.slice(0, 7)} × ${hoursPerDay} hours a day`,
        warnings: [
          `no hours were recorded in ${year}: valued at the hourly rate of the employment terms`,
        ],
      };
    }
    return {
      problem: `no hours with an hourly rate were recorded in ${year}, to average the hourly pay`,
    };
  }

  const recordShare = rowJobShare(decemberRow);
  const recordMonthly = num(decemberRow.base_salary) + num(decemberRow.global_additional_hours);
  const fromRecord = recordMonthly > 0 && recordShare > 0 ? recordMonthly / recordShare : null;
  const termsMonthly = num(terms?.base_salary) + num(terms?.global_overtime_amount);
  const fromTerms =
    terms?.pay_basis === 'MONTHLY' && termsMonthly > 0 && termsShare > 0
      ? termsMonthly / termsShare
      : null;

  if (fromTerms !== null && (fromRecord === null || fromTerms > fromRecord)) {
    return {
      dailyWage: fromTerms / divisor,
      basis: `(base salary + global overtime of the employment terms from ${terms!.effective_from.slice(0, 7)}) / job share ${termsShare} / ${divisor} working days`,
      warnings:
        fromRecord === null
          ? [
              `the salary record of ${december} has no regular pay (unpaid or maternity leave?): valued at the wage of the employment terms`,
            ]
          : [],
    };
  }
  if (fromRecord !== null) {
    return {
      dailyWage: fromRecord / divisor,
      basis: `(base salary + global overtime of ${december}) / job share ${recordShare} / ${divisor} working days`,
      warnings: [],
    };
  }
  return {
    problem: `the salary record of ${december} has no regular pay (base salary) for the daily wage, and no monthly employment terms give one`,
  };
}

/**
 * The employer's costs on vacation pay, in percent, for a business that includes them: its flat
 * rate when set above 0, otherwise the employee's own from the December salary record. Vacation pay is salary, so the employer
 * pays Bituach Leumi, pension, severance and training fund on it:
 * - Bituach Leumi: the employer's amount over the month's insurable pay (gross plus imputed
 *   income), an average of the reduced and full rates.
 * - Pension, severance and training fund: the employer's rate on the record, or the amount over
 *   the base salary when the record has no rate.
 * - Severance only under section 14: without it, severance is a liability of its own on the final
 *   salary, and adding it here would count it twice. Taken as section 14 unless the employee's
 *   pension fund account says otherwise: none, or only from a later month.
 * Health tax is the employee's alone.
 */
export function employerCostRate(params: {
  decemberRow: SalaryRow | undefined;
  /** The pension fund account in force in December, when recorded. */
  pensionAccount?: Pick<IGetFundAccountsByWorkerIdsResult, 'section_14' | 'section_14_from'> | null;
  settings?: Pick<VacationReserveSettings, 'employerCostRate'>;
}): { rate: number; basis: string; warnings: string[] } | null {
  const { decemberRow, pensionAccount, settings } = params;
  if (settings?.employerCostRate != null && settings.employerCostRate > 0) {
    return {
      rate: settings.employerCostRate,
      basis: 'the business’s employer cost rate',
      warnings: [],
    };
  }
  if (!decemberRow) {
    return null;
  }
  const base = num(decemberRow.base_salary);
  const rateOf = (amount: string | null, percentage: number | null): number => {
    if (percentage != null && percentage > 0 && num(amount) > 0) {
      return percentage;
    }
    return base > 0 ? (num(amount) / base) * 100 : 0;
  };
  const insurable = salaryRowGross(decemberRow) + num(decemberRow.zkufot);
  const nationalInsurance =
    insurable > 0 ? (num(decemberRow.social_security_amount_employer) / insurable) * 100 : 0;
  const pension = rateOf(
    decemberRow.pension_employer_amount,
    decemberRow.pension_employer_percentage,
  );
  const december = decemberRow.month.slice(0, 7);
  const section14 =
    pensionAccount?.section_14 !== false &&
    (pensionAccount?.section_14_from ?? '').slice(0, 7) <= december;
  const severance = section14
    ? rateOf(
        decemberRow.compensations_employer_amount,
        decemberRow.compensations_employer_percentage,
      )
    : 0;
  const trainingFund = rateOf(
    decemberRow.training_fund_employer_amount,
    decemberRow.training_fund_employer_percentage,
  );
  const rate = round2(nationalInsurance + pension + severance + trainingFund);
  const parts = [
    `Bituach Leumi ${round2(nationalInsurance)}%`,
    `pension ${round2(pension)}%`,
    section14 ? `severance ${round2(severance)}%` : 'severance not included (no section 14)',
    `training fund ${round2(trainingFund)}%`,
  ];
  return {
    rate,
    basis: `employer contributions of ${december}: ${parts.join(', ')}`,
    warnings:
      rate === 0
        ? [
            `the salary record of ${december} has no employer contributions: no employer costs are added`,
          ]
        : [],
  };
}

/**
 * The vacation reserve schedule at the end of `year`: for each employee employed at year end, the
 * vacation balance (walked from the latest known balance, see `walkLeaveBalance`), the daily wage
 * and the provision. Leavers are not in it: their reserve is released through the change.
 *
 * The provision is the balance times a full-time day's wage (see `vacationDailyWage`), plus the
 * employer's costs on that pay when the business includes them (see `employerCostRate`).
 *
 * While the year is running it is an estimate: the balance as of the latest salary record, at that
 * record's wage.
 *
 * @param adminContext the business it is for; the request's primary one when left out
 */
export async function buildVacationReserveSchedule(
  injector: Injector,
  year: number,
  adminContext?: AdminContext,
): Promise<VacationReserveScheduleProto> {
  const {
    ownerId,
    salaries: {
      vacationReserveTaxCategoryId,
      vacationReserveExpensesTaxCategoryId,
      vacationReserveDivisorFiveDayWeek,
      vacationReserveDivisorSixDayWeek,
      vacationReserveEmployerCostRate,
      vacationReserveIncludeEmployerCosts,
    },
  } = adminContext ?? (await injector.get(AdminContextProvider).getVerifiedAdminContext());
  const settings: VacationReserveSettings = {
    divisorFiveDayWeek: vacationReserveDivisorFiveDayWeek ?? null,
    divisorSixDayWeek: vacationReserveDivisorSixDayWeek ?? null,
    includeEmployerCosts: vacationReserveIncludeEmployerCosts ?? false,
    employerCostRate: vacationReserveEmployerCostRate ?? null,
  };
  if (!vacationReserveTaxCategoryId) {
    throw new GraphQLError(`Vacation reserves tax category is not set`);
  }
  if (!vacationReserveExpensesTaxCategoryId) {
    throw new GraphQLError(`Vacation reserves expenses tax category is not set`);
  }

  const yearEnd = endOfTimelessYear(year);
  const throughMonth = `${year}-12`;
  const isEstimate = isYearEndEstimate(yearEnd);

  const [salaries, allEmployees, openings, vacationLedgerRecords] = await Promise.all([
    injector
      .get(SalariesProvider)
      .getSalaryRecordsByDates({ ownerId, fromDate: '2000-01', toDate: throughMonth }),
    injector.get(EmployeesProvider).getEmployeesByEmployerLoader.load(ownerId),
    injector.get(LeaveBalancesProvider).getLeaveBalancesByOwner(ownerId),
    injector
      .get(LedgerProvider)
      .getLedgerRecordsByFinancialEntityIdLoader.load(vacationReserveTaxCategoryId),
  ]);

  const employees = allEmployees.filter(
    employee =>
      getTimelessDateYear(employee.start_work_date) <= year &&
      !(employee.end_work_date && employee.end_work_date <= yearEnd),
  );
  const facts = injector.get(EmployeeFactsProvider);
  const [termsLists, fundLists] = await Promise.all([
    Promise.all(
      employees.map(employee => facts.termsByWorkerLoader(ownerId).load(employee.business_id)),
    ),
    Promise.all(
      employees.map(employee =>
        facts.fundAccountsByWorkerLoader(ownerId).load(employee.business_id),
      ),
    ),
  ]);

  const lines: VacationReserveLineProto[] = employees.map((employee, index) => {
    const startDate = String(employee.start_work_date);
    const endMonth = employee.end_work_date ? String(employee.end_work_date).slice(0, 7) : null;
    const rows = salaries.filter(
      record =>
        record.employee_id === employee.business_id &&
        record.month.slice(0, 7) >= startDate.slice(0, 7) &&
        (!endMonth || record.month.slice(0, 7) <= endMonth),
    );
    const workDaysOf = workDaysPerWeekFromTerms(termsLists[index]);
    const walk = walkLeaveBalance('VACATION', {
      startDate,
      throughMonth,
      rows: rows as LeaveSalaryRow[],
      openings: openings.filter(
        opening => opening.employee_id === employee.business_id,
      ) as LeaveOpeningBalance[],
      workDaysPerWeekOf: workDaysOf,
    });

    const problems = walk.problems.map(describeLeaveIssue);
    const warnings = walk.warnings.map(describeLeaveIssue);

    const workDaysPerWeek = workDaysOf(throughMonth);
    // December's record, or while the year is running the latest one there is
    const wageMonth = isEstimate
      ? rows.reduce<string | undefined>((latest, row) => {
          const month = row.month.slice(0, 7);
          return latest && latest > month ? latest : month;
        }, undefined)
      : throughMonth;
    const yearRows = rows.filter(
      row => row.month.slice(0, 4) === (wageMonth ?? throughMonth).slice(0, 4),
    );
    const decemberRow = yearRows.find(row => row.month.slice(0, 7) === wageMonth);
    const wage = vacationDailyWage({
      year,
      wageMonth,
      rows: yearRows,
      terms: termsLists[index],
      workDaysPerWeek,
      settings,
    });
    let dailyWage: number | null = null;
    let dailyWageBasis: string | null = null;
    if ('problem' in wage) {
      problems.push(wage.problem);
    } else {
      dailyWage = wage.dailyWage;
      dailyWageBasis = wage.basis;
      warnings.push(...wage.warnings);
      if (wageMonth && wageMonth !== throughMonth) {
        warnings.push(estimatedWageWarning(throughMonth, wageMonth));
      }
    }
    const pensionAccount = versionInMonth(
      fundLists[index].filter(account => account.fund_kind === 'PENSION'),
      throughMonth,
    );
    const costs = settings.includeEmployerCosts
      ? employerCostRate({ decemberRow, pensionAccount, settings })
      : EMPLOYER_COSTS_OFF;
    if (costs) {
      warnings.push(...costs.warnings);
    }

    let vacationPay: number | null = null;
    let employerCosts: number | null = null;
    let amount: number | null = null;
    if (!problems.length && walk.balance !== null && dailyWage !== null && costs) {
      if (walk.balance < 0) {
        warnings.push(
          `the vacation balance is negative (${walk.balance} days): advance leave is not offset against other employees, so the provision is 0`,
        );
        vacationPay = 0;
        employerCosts = 0;
        amount = 0;
      } else {
        vacationPay = Math.round(walk.balance * dailyWage);
        employerCosts = Math.round((vacationPay * costs.rate) / 100);
        amount = vacationPay + employerCosts;
      }
    }

    return {
      id: `vacation-reserve:${ownerId}:${year}:${employee.business_id}`,
      employeeId: employee.business_id,
      anchor: walk.anchor,
      monthsWalked: walk.monthsWalked,
      accrued: walk.accrued,
      taken: walk.taken,
      redeemed: walk.redeemed,
      days: walk.balance,
      workDaysPerWeek,
      wageMonth: decemberRow ? (wageMonth ?? null) : null,
      dailyWage: dailyWage === null ? null : round2(dailyWage),
      dailyWageBasis,
      vacationPay,
      employerCostRate: costs?.rate ?? null,
      employerCostBasis: costs?.basis ?? null,
      employerCosts,
      amount,
      problems,
      warnings,
    };
  });

  const previousReserve = vacationLedgerRecords.reduce((acc, record) => {
    let factor = 0;
    if (record.value_date >= yearEnd) {
      return acc;
    }
    if (
      record.credit_entity1 === vacationReserveTaxCategoryId ||
      record.debit_entity1 === vacationReserveExpensesTaxCategoryId
    ) {
      factor = 1;
    } else if (
      record.credit_entity1 === vacationReserveExpensesTaxCategoryId ||
      record.debit_entity1 === vacationReserveTaxCategoryId
    ) {
      factor = -1;
    }
    return acc + Number(record.credit_local_amount1) * factor;
  }, 0);

  const complete = lines.every(line => line.amount !== null);
  const totalReserve = complete ? lines.reduce((sum, line) => sum + (line.amount ?? 0), 0) : null;
  return {
    id: `vacation-reserve:${ownerId}:${year}`,
    year,
    lines,
    totalReserve,
    previousReserve,
    change: totalReserve === null ? null : totalReserve - previousReserve,
  };
}

/**
 * The change in the vacation reserve to book for `year`. Throws one error naming every employee (by
 * id) whose provision cannot be calculated, and what is missing.
 */
export async function calculateVacationReserveAmount(injector: Injector, year: number) {
  const schedule = await buildVacationReserveSchedule(injector, year);
  if (schedule.change === null) {
    const details = schedule.lines
      .filter(line => line.problems.length)
      .map(line => `employee ${line.employeeId}: ${line.problems.join('; ')}`);
    throw new GraphQLError(
      `The vacation reserve for ${year} cannot be calculated. ${details.join('. ')}`,
      { extensions: { code: 'VACATION_RESERVE_INCOMPLETE' } },
    );
  }
  return { vacationReserveAmount: schedule.change };
}

function estimatedWageWarning(missingMonth: string, usedMonth: string): string {
  return `there is no salary record for ${missingMonth} yet: an estimate, valued at the one of ${usedMonth}`;
}
