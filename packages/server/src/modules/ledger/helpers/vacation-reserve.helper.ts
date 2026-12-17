import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import {
  AVERAGE_MONTHLY_WORK_DAYS,
  AVERAGE_MONTHLY_WORK_HOURS,
} from '../../../shared/constants.js';
import { endOfTimelessYear, getTimelessDateYear } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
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

/**
 * Working days in a month for a daily wage: 21.67 for a 5-day week, 25 for a 6-day week (the usual
 * Israeli divisors). A balance is counted in the working days of the employee's week, so the wage
 * must be divided by the same week.
 */
export const MONTHLY_WORK_DAYS_SIX_DAY_WEEK = 25;

export function monthlyWorkDays(workDaysPerWeek: number): number {
  return workDaysPerWeek >= 6 ? MONTHLY_WORK_DAYS_SIX_DAY_WEEK : AVERAGE_MONTHLY_WORK_DAYS;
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
  /** The month of the salary record the wage comes from. */
  wageMonth: string | null;
  /** A full-time day's wage; null without a valid salary record. */
  dailyWage: number | null;
  dailyWageBasis: string | null;
  /** The provision for the employee: never below 0. Null when it cannot be calculated. */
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

/**
 * The daily wage of a full-time day, from one salary record. The balance accrues by job share, so a
 * part-timer's pay is scaled back up to full time here and job share is applied once.
 * - Monthly: (base salary + global overtime) / job share / monthly working days.
 * - Hourly (job percentage 0): the hourly rate × a full-time month's hours / monthly working days.
 */
export function fullTimeDailyWage(
  row: Pick<
    IGetSalaryRecordsByDatesResult,
    'job_percentage' | 'hours' | 'hourly_rate' | 'base_salary' | 'global_additional_hours'
  >,
  workDaysPerWeek: number,
): { dailyWage: number; basis: string } | null {
  const divisor = monthlyWorkDays(workDaysPerWeek);
  const percentage = Number(row.job_percentage);
  if (Number.isFinite(percentage) && percentage > 0) {
    const share = rowJobShare(row);
    const monthly = Number(row.base_salary ?? 0) + Number(row.global_additional_hours ?? 0);
    if (!Number.isFinite(monthly) || monthly <= 0 || share <= 0) {
      return null;
    }
    return {
      dailyWage: monthly / share / divisor,
      basis: `(base salary + global overtime) / job share ${share} / ${divisor} working days`,
    };
  }
  const rate = Number(row.hourly_rate);
  if (!Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  return {
    dailyWage: (rate * AVERAGE_MONTHLY_WORK_HOURS) / divisor,
    basis: `hourly rate × ${AVERAGE_MONTHLY_WORK_HOURS} hours / ${divisor} working days`,
  };
}

/**
 * The vacation reserve schedule at the end of `year`: for each employee employed at year end, the
 * vacation balance (walked from the latest known balance, see `walkLeaveBalance`), the daily wage
 * and the provision. Leavers are not in it: their reserve is released through the change.
 *
 * The provision is the balance times a full-time day's wage. It does not include the employer's
 * costs on vacation pay (Bituach Leumi, pension and severance).
 */
export async function buildVacationReserveSchedule(
  injector: Injector,
  year: number,
): Promise<VacationReserveScheduleProto> {
  const {
    ownerId,
    salaries: { vacationReserveTaxCategoryId, vacationReserveExpensesTaxCategoryId },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  if (!vacationReserveTaxCategoryId) {
    throw new GraphQLError(`Vacation reserves tax category is not set`);
  }
  if (!vacationReserveExpensesTaxCategoryId) {
    throw new GraphQLError(`Vacation reserves expenses tax category is not set`);
  }

  const yearEnd = endOfTimelessYear(year);
  const throughMonth = `${year}-12`;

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
  const termsLists = await Promise.all(
    employees.map(employee =>
      injector.get(EmployeeFactsProvider).termsByWorkerLoader(ownerId).load(employee.business_id),
    ),
  );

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

    const latest = rows.reduce<IGetSalaryRecordsByDatesResult | null>(
      (found, record) => (!found || record.month > found.month ? record : found),
      null,
    );
    const workDaysPerWeek = workDaysOf(throughMonth);
    const wage = latest ? fullTimeDailyWage(latest, workDaysPerWeek) : null;
    if (!latest) {
      problems.push('no salary record to take the daily wage from');
    } else if (!wage) {
      problems.push(
        `the salary record of ${latest.month} has no valid salary amount for the daily wage`,
      );
    }

    let amount: number | null = null;
    if (!problems.length && walk.balance !== null && wage) {
      if (walk.balance < 0) {
        warnings.push(
          `the vacation balance is negative (${walk.balance} days): advance leave is not offset against other employees, so the provision is 0`,
        );
        amount = 0;
      } else {
        amount = Math.round(walk.balance * wage.dailyWage);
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
      wageMonth: latest?.month ?? null,
      dailyWage: wage ? Math.round(wage.dailyWage * 100) / 100 : null,
      dailyWageBasis: wage?.basis ?? null,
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
