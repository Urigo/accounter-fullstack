import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AVERAGE_MONTHLY_WORK_HOURS } from '../../../shared/constants.js';
import {
  currentTenantYear,
  differenceInTimelessYears,
  endOfTimelessMonth,
  endOfTimelessYear,
  getTimelessDateDay,
  getTimelessDateMonth,
  getTimelessDateYear,
  timelessDateFromParts,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { EmployeesProvider } from '../../salaries/providers/employees.provider.js';
import { RecoveryProvider } from '../../salaries/providers/recovery.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import type {
  IGetEmployeesByEmployerResult,
  IGetSalaryRecordsByDatesResult,
} from '../../salaries/types.js';
import { LedgerProvider } from '../providers/ledger.provider.js';

function recoveryDaysPerYearsOfExperience(years: number) {
  if (years === 1) {
    return 5;
  }
  if (years >= 2 && years <= 3) {
    return 6;
  }
  if (years >= 4 && years <= 10) {
    return 7;
  }
  if (years >= 11 && years <= 15) {
    return 8;
  }
  if (years >= 16 && years <= 19) {
    return 9;
  }
  if (years >= 20) {
    return 10;
  }
  return 0;
}

// returns the parts of the month that the employee worked, first is pre-anniversary
function calculateMonthPart(
  year: number,
  month: number,
  startDate: TimelessDateString,
  endDate: TimelessDateString | null,
): [number, number] {
  const daysInMonth = (date: TimelessDateString) => getTimelessDateDay(endOfTimelessMonth(date));
  const isAnniversaryMonth = getTimelessDateMonth(startDate);
  const isTerminationMonth =
    endDate && getTimelessDateYear(endDate) === year && getTimelessDateMonth(endDate) === month;
  if (isAnniversaryMonth) {
    if (isTerminationMonth) {
      // case both anniversary month and termination month
      const isPreAnniversaryTermination =
        getTimelessDateDay(endDate) < getTimelessDateDay(startDate);
      const tillTerminationPart = (getTimelessDateDay(endDate) - 1) / daysInMonth(endDate);
      if (isPreAnniversaryTermination) {
        return [tillTerminationPart, 0];
      }

      const inBetweenPart =
        (getTimelessDateDay(endDate) - getTimelessDateDay(startDate)) / daysInMonth(endDate);
      return [tillTerminationPart - inBetweenPart, inBetweenPart];
    }

    const part1 = (getTimelessDateDay(startDate) - 1) / daysInMonth(startDate);
    return [part1, 1 - part1];
  }
  if (isTerminationMonth) {
    const part1 = (getTimelessDateDay(endDate) - 1) / daysInMonth(endDate);
    return [part1, 0];
  }

  // TODO: calculate working days / unpaid leave days / any other relevant factor

  return [1, 0];
}

/** Whether the recovery reserve of `year` counts the employee: employed at its end */
export function isInRecoveryReserve(
  employee: Pick<IGetEmployeesByEmployerResult, 'start_work_date' | 'end_work_date'>,
  year: number,
): boolean {
  return (
    getTimelessDateYear(employee.start_work_date) <= year &&
    !(employee.end_work_date && employee.end_work_date <= endOfTimelessYear(year))
  );
}

/** Whether a salary record's month (YYYY-MM) falls in the employment */
export function isSalaryMonthInEmployment(
  month: string,
  startDate: TimelessDateString,
  endDate: TimelessDateString | null,
): boolean {
  const monthStart = `${month}-01` as TimelessDateString;
  return startDate <= endOfTimelessMonth(monthStart) && !(endDate && endDate < monthStart);
}

/** The recovery day values, by year */
export async function loadRecoveryDayValues(injector: Injector): Promise<Map<number, number>> {
  const records = await injector.get(RecoveryProvider).getRecoveryData();
  return new Map(records.map(record => [record.year, Number(record.day_value)]));
}

/**
 * The recovery day value a salary month is counted at. The value of a year is in force from July of
 * the year before it. It is published late, so a year that has none yet, from the current one on,
 * takes the value of the month's own year.
 */
export function recoveryDayValueOfMonth(
  dayValueByYear: ReadonlyMap<number, number>,
  year: number,
  month: number,
): {
  /** The year whose value the month needs */
  valueYear: number;
  dayValue: number | null;
  /** The year whose value stands in for it; null when its own is used, or there is none */
  fallbackYear: number | null;
} {
  const valueYear = month >= 7 ? year + 1 : year;
  const own = dayValueByYear.get(valueYear);
  if (own) {
    return { valueYear, dayValue: own, fallbackYear: null };
  }
  const fallback = valueYear >= currentTenantYear() ? dayValueByYear.get(year) : undefined;
  return fallback
    ? { valueYear, dayValue: fallback, fallbackYear: year }
    : { valueYear, dayValue: null, fallbackYear: null };
}

export async function calculateRecoveryReserveAmount(injector: Injector, year: number) {
  const {
    ownerId,
    salaries: { recoveryReserveExpensesTaxCategoryId, recoveryReserveTaxCategoryId },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  if (!recoveryReserveExpensesTaxCategoryId) {
    throw new GraphQLError('Recovery reserve expenses tax category is not set');
  }
  if (!recoveryReserveTaxCategoryId) {
    throw new GraphQLError('Recovery reserve tax category is not set');
  }

  const salariesPromise = injector
    .get(SalariesProvider)
    .getSalaryRecordsByDates({ ownerId, fromDate: '2000-01', toDate: `${year}-12` });
  const employeesPromise = injector
    .get(EmployeesProvider)
    .getEmployeesByEmployerLoader.load(ownerId);
  const recoveryDataPromise = loadRecoveryDayValues(injector);
  const recoveryLedgerRecordsPromise = injector
    .get(LedgerProvider)
    .getLedgerRecordsByFinancialEntityIdLoader.load(recoveryReserveTaxCategoryId);
  const [salaries, employees, recoveryDayValueByYear, recoveryLedgerRecords] = await Promise.all([
    salariesPromise,
    employeesPromise,
    recoveryDataPromise,
    recoveryLedgerRecordsPromise,
  ]);

  const employeeMap = new Map<
    string,
    {
      startDate: TimelessDateString;
      endDate: TimelessDateString | null;
      payedRecoveryAmount: number;
      totalRecoveryAmount: number;
      salaries: Record<number, Record<number, IGetSalaryRecordsByDatesResult>>;
      employee: IGetEmployeesByEmployerResult;
    }
  >();

  for (const employee of employees) {
    if (!isInRecoveryReserve(employee, year)) {
      continue;
    }
    employeeMap.set(employee.business_id, {
      startDate: employee.start_work_date!,
      endDate: employee.end_work_date,
      salaries: {},
      payedRecoveryAmount: 0,
      totalRecoveryAmount: 0,
      employee,
    });
  }

  for (const salaryRecord of salaries) {
    // skip if employee is not found
    if (!employeeMap.has(salaryRecord.employee_id)) {
      continue;
    }
    const employee = employeeMap.get(salaryRecord.employee_id)!;
    // skip if salary record outside of employee's employment dates
    if (!isSalaryMonthInEmployment(salaryRecord.month, employee.startDate, employee.endDate)) {
      continue;
    }

    const [yearString, monthString] = salaryRecord.month.split('-');

    // validate year
    const year = Number(yearString);
    if (Number.isNaN(year)) {
      throw new GraphQLError(`Year is not valid, got ${yearString}`);
    }
    if (year < 2000) {
      throw new GraphQLError(`Year is below coverage limit (2000), got ${yearString}`);
    }

    // validate month
    const month = Number(monthString);
    if (Number.isNaN(month) || month < 1 || month > 12) {
      throw new GraphQLError(`Month is not valid, got ${monthString}`);
    }

    const { valueYear, dayValue } = recoveryDayValueOfMonth(recoveryDayValueByYear, year, month);
    if (!dayValue) {
      throw new GraphQLError(`No recovery day value for year ${valueYear}`);
    }

    const isAnniversaryMonth = getTimelessDateMonth(employee.startDate) === month;
    const isLastSalary =
      employee.endDate &&
      getTimelessDateYear(employee.endDate) === year &&
      getTimelessDateMonth(employee.endDate) === month;
    const isHourlyPayed =
      Number.isNaN(Number(salaryRecord.job_percentage)) ||
      Number(salaryRecord.job_percentage) === 0;
    const shouldCalculateMonthParts = (isAnniversaryMonth || isLastSalary) && !isHourlyPayed;
    const monthParts = shouldCalculateMonthParts
      ? calculateMonthPart(year, month, employee.startDate, employee.endDate)
      : [1, 0];

    const yearsWorked =
      differenceInTimelessYears(
        endOfTimelessMonth(timelessDateFromParts(year, month, 1)),
        employee.startDate,
      ) + (isAnniversaryMonth && !isHourlyPayed ? 0 : 1);
    const recoveryDays = recoveryDaysPerYearsOfExperience(yearsWorked) / 12;
    const jobPercentage = isHourlyPayed
      ? Number(salaryRecord.hours) / AVERAGE_MONTHLY_WORK_HOURS
      : Number(salaryRecord.job_percentage) / 100;

    employee.totalRecoveryAmount += recoveryDays * monthParts[0] * jobPercentage * dayValue;

    if (isAnniversaryMonth && !isHourlyPayed) {
      const recoveryDays = recoveryDaysPerYearsOfExperience(yearsWorked + 1) / 12;
      employee.totalRecoveryAmount += recoveryDays * monthParts[1] * jobPercentage * dayValue;
    }

    employee.salaries[year] ??= {};
    employee.salaries[year][month] = salaryRecord;

    if (salaryRecord.recovery) {
      employee.payedRecoveryAmount += Number(salaryRecord.recovery);
    }
  }

  let recoveryReserveAmount = 0;

  for (const employeeData of Array.from(employeeMap.values())) {
    recoveryReserveAmount += employeeData.totalRecoveryAmount - employeeData.payedRecoveryAmount;
  }

  const prevRecoveryReserveAmount = recoveryLedgerRecords.reduce((acc, record) => {
    if (record.value_date >= endOfTimelessYear(year)) {
      return acc;
    }
    let factor = 0;
    if (
      record.credit_entity1 === recoveryReserveTaxCategoryId ||
      record.debit_entity1 === recoveryReserveExpensesTaxCategoryId
    ) {
      factor = 1;
    } else if (
      record.credit_entity1 === recoveryReserveExpensesTaxCategoryId ||
      record.debit_entity1 === recoveryReserveTaxCategoryId
    ) {
      factor = -1;
    }
    return acc + Number(record.credit_local_amount1) * factor;
  }, 0);
  recoveryReserveAmount -= prevRecoveryReserveAmount;

  return { recoveryReserveAmount };
}
