import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AVERAGE_MONTHLY_WORK_DAYS } from '../../../shared/constants.js';
import {
  endOfTimelessMonth,
  endOfTimelessYear,
  getTimelessDateYear,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { EmployeesProvider } from '../../salaries/providers/employees.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import type {
  IGetEmployeesByEmployerResult,
  IGetSalaryRecordsByDatesResult,
} from '../../salaries/types.js';
import { LedgerProvider } from '../providers/ledger.provider.js';

export async function calculateVacationReserveAmount(injector: Injector, year: number) {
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

  const salariesPromise = injector
    .get(SalariesProvider)
    .getSalaryRecordsByDates({ ownerId, fromDate: `${year}-01`, toDate: `${year}-12` });
  const employeesPromise = injector
    .get(EmployeesProvider)
    .getEmployeesByEmployerLoader.load(ownerId);
  const vacationLedgerRecordsPromise = injector
    .get(LedgerProvider)
    .getLedgerRecordsByFinancialEntityIdLoader.load(vacationReserveTaxCategoryId);
  const [salaries, employees, vacationLedgerRecords] = await Promise.all([
    salariesPromise,
    employeesPromise,
    vacationLedgerRecordsPromise,
  ]);

  const yearEnd = endOfTimelessYear(year);
  const decemberMonth = `${year}-12`;
  // the last three months of the year, for averaging an hourly employee's pay
  const averagingFromMonth = `${year}-10`;

  type EmployeeYear = {
    employee: IGetEmployeesByEmployerResult;
    december: IGetSalaryRecordsByDatesResult | null;
    lastMonths: IGetSalaryRecordsByDatesResult[];
  };
  const employeeMap = new Map<string, EmployeeYear>();

  // employees who left by year-end are excluded: their reserve is released through the delta
  for (const employee of employees) {
    if (getTimelessDateYear(employee.start_work_date!) > year) {
      continue;
    }
    if (employee.end_work_date && employee.end_work_date <= yearEnd) {
      continue;
    }

    employeeMap.set(employee.business_id, { employee, december: null, lastMonths: [] });
  }

  for (const salaryRecord of salaries) {
    const entry = employeeMap.get(salaryRecord.employee_id);
    // skip if employee is not found
    if (!entry) {
      continue;
    }
    // skip if salary record outside of employee's employment dates
    const salaryMonthStart = `${salaryRecord.month}-01` as TimelessDateString;
    if (entry.employee.start_work_date > endOfTimelessMonth(salaryMonthStart)) {
      continue;
    }
    if (entry.employee.end_work_date && entry.employee.end_work_date < salaryMonthStart) {
      continue;
    }

    if (salaryRecord.month === decemberMonth) {
      entry.december = salaryRecord;
    }
    if (salaryRecord.month >= averagingFromMonth) {
      entry.lastMonths.push(salaryRecord);
    }
  }

  let vacationReserveAmount = 0;
  const employeesWithoutDecemberPayslip: string[] = [];
  const employeesWithoutBalance: string[] = [];
  const employeesWithoutPay: string[] = [];

  for (const { employee, december, lastMonths } of employeeMap.values()) {
    // The reserve is the balance on the December payslip, so that it covers the whole year. A
    // later month's balance is never used, and an earlier one is not used in its place: an
    // employee active at year-end with no December payslip (December payroll not loaded yet, or
    // a whole year of unpaid leave) stops the calculation, so the gap is decided, not booked.
    if (!december) {
      employeesWithoutDecemberPayslip.push(employee.business_id);
      continue;
    }
    if (december.vacation_days_balance == null || december.vacation_days_balance === '') {
      employeesWithoutBalance.push(employee.business_id);
      continue;
    }
    const vacationDays = Number(december.vacation_days_balance);

    const dailyWage = dailyWageOf(december, lastMonths);
    if (dailyWage == null) {
      employeesWithoutPay.push(employee.business_id);
      continue;
    }
    vacationReserveAmount += Math.round(vacationDays * dailyWage);
  }

  const problems = [
    employeesWithoutDecemberPayslip.length
      ? `no ${decemberMonth} payslip for employees: ${employeesWithoutDecemberPayslip.join(', ')}`
      : null,
    employeesWithoutBalance.length
      ? `missing ${year} year-end vacation days balance for employees: ${employeesWithoutBalance.join(', ')}`
      : null,
    employeesWithoutPay.length
      ? `no valid salary amount at the end of ${year} for employees: ${employeesWithoutPay.join(', ')}`
      : null,
  ].filter(Boolean);
  if (problems.length) {
    throw new GraphQLError(`Cannot calculate the ${year} vacation reserve: ${problems.join('; ')}`);
  }

  const prevVacationReserveAmount = vacationLedgerRecords.reduce((acc, record) => {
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
  vacationReserveAmount -= prevVacationReserveAmount;

  return { vacationReserveAmount };
}

/**
 * The value of one day of the employee's vacation balance, or null when the pay is missing.
 *
 * The balance is counted in the employee's own working days, scaled by job percentage: the
 * payroll engine accrues the full-time yearly days × job % (`monthlyLeaveAccrual`). A part-timer
 * at 50% who works half the days of the month earns half the pay over half the days, so a day is
 * worth `pay / (AVERAGE_MONTHLY_WORK_DAYS × 50%)`, a full day's wage. Dividing the part-time pay
 * by the full-time days would apply the job percentage a second time, on top of the balance.
 *
 * Hourly employees (job percentage 0) have no job percentage to scale by: their pay is averaged
 * over the year's last three months (as vacation pay is for employees without a fixed monthly
 * salary), so that one short December does not understate the reserve, and divided by the average
 * monthly work days.
 */
function dailyWageOf(
  december: IGetSalaryRecordsByDatesResult,
  lastMonths: IGetSalaryRecordsByDatesResult[],
): number | null {
  const jobPercentage = Number(december.job_percentage);
  const isHourly = Number.isNaN(jobPercentage) || jobPercentage === 0;

  if (isHourly) {
    const monthlyPays = lastMonths.map(record => Number(record.hourly_rate) * Number(record.hours));
    if (monthlyPays.some(pay => Number.isNaN(pay))) {
      return null;
    }
    const averagePay = monthlyPays.reduce((sum, pay) => sum + pay, 0) / monthlyPays.length;
    return averagePay > 0 ? averagePay / AVERAGE_MONTHLY_WORK_DAYS : null;
  }

  const monthlyPay = Number(december.base_salary) + Number(december.global_additional_hours ?? 0);
  if (!monthlyPay || Number.isNaN(monthlyPay)) {
    return null;
  }
  return monthlyPay / ((AVERAGE_MONTHLY_WORK_DAYS * jobPercentage) / 100);
}
