import {
  employerCostBreakdownOfSalaryRecord,
  salaryMonthYear,
  type EmployerCostRecord,
} from '../../salaries/helpers/employer-cost.helper.js';
import { normalizeIdNumber } from './shareholders.helper.js';

/**
 * The salary a shareholder was paid as a worker of the company, as form 1214 record 1020 splits
 * it: the salary months January to September and October to December of the tax year.
 */
export interface ShareholderPayrollSalary {
  salaryMonths1To9: number;
  salaryMonths10To12: number;
}

/** The columns of a salary record the shareholder salaries need. */
export interface ShareholderSalaryRecord extends EmployerCostRecord {
  /** The salary month, `yyyy-MM` (a `yyyy-MM-dd` value is read by its prefix). */
  month: string;
  /** The worker's business id. */
  employee_id: string;
}

/** The columns of a worker (`employees` row) a shareholder is matched by. */
export interface ShareholderWorker {
  /** The worker's business id, the `employee_id` of its salary records. */
  business_id: string;
  national_id: string | null;
}

/** The parts of a shareholder that pick its worker. */
export interface ShareholderWorkerKey {
  idNumber: string;
  businessId: string | null;
}

/**
 * Rounds to whole shekels, half away from zero. Form 1214 amounts are whole shekels, and the report
 * rejects a fraction rather than rounding it, so a figure with agorot would block the file.
 */
const roundToShekel = (value: number) => Math.sign(value) * Math.round(Math.abs(value));

/**
 * The gross salary of every worker in `year`, by worker id, split into the salary months 1-9 and
 * 10-12. A worker without a salary record in the year is not in the map.
 *
 * Gross salary is the pay itself (שכר ברוטו), without what the employer pays on top of it: base
 * salary, global additional hours, bonus, gift, recovery, vacation takeout, reserve duty pay and
 * travel and subsistence, the `salaryExpense` of the salary ledger. Employer national insurance,
 * pension, compensations and training fund are not part of it, and neither are zkufot (imputed
 * benefits), which the form reports under "other payments".
 *
 * A record belongs to the month it is the salary of, not the month it was paid in. Records of
 * other years, and records whose month cannot be read, are ignored. Each of the two sums is rounded once, after
 * adding up, to whole shekels, the unit of the form.
 */
export function payrollSalariesByWorker(
  records: ReadonlyArray<ShareholderSalaryRecord>,
  year: number,
): Map<string, ShareholderPayrollSalary> {
  const salaries = new Map<string, ShareholderPayrollSalary>();
  for (const record of records) {
    if (salaryMonthYear(record.month) !== year) {
      continue;
    }
    const month = Number(record.month.slice(5, 7));
    if (!(month >= 1 && month <= 12)) {
      continue;
    }
    const gross = employerCostBreakdownOfSalaryRecord(record).salaryExpense;
    const salary = salaries.get(record.employee_id) ?? {
      salaryMonths1To9: 0,
      salaryMonths10To12: 0,
    };
    if (month <= 9) {
      salary.salaryMonths1To9 += gross;
    } else {
      salary.salaryMonths10To12 += gross;
    }
    salaries.set(record.employee_id, salary);
  }
  for (const salary of salaries.values()) {
    salary.salaryMonths1To9 = roundToShekel(salary.salaryMonths1To9);
    salary.salaryMonths10To12 = roundToShekel(salary.salaryMonths10To12);
  }
  return salaries;
}

/**
 * The worker a shareholder is: the worker whose business is the shareholder's linked business, or
 * else the worker with the shareholder's ID number (both compared zero-padded to 9 digits).
 * `undefined` when the shareholder is not a worker of the company.
 */
export function findShareholderWorker<T extends ShareholderWorker>(
  shareholder: ShareholderWorkerKey,
  workers: ReadonlyArray<T>,
): T | undefined {
  const linked = shareholder.businessId
    ? workers.find(worker => worker.business_id === shareholder.businessId)
    : undefined;
  return (
    linked ??
    workers.find(
      worker =>
        worker.national_id != null &&
        normalizeIdNumber(worker.national_id) === shareholder.idNumber,
    )
  );
}

/** The payroll data of an owner and tax year the shareholder salaries are read from. */
export interface ShareholderPayrollData {
  workers: ReadonlyArray<ShareholderWorker>;
  /** {@link payrollSalariesByWorker} of the year. */
  salariesByWorker: ReadonlyMap<string, ShareholderPayrollSalary>;
}

/**
 * The gross salary payroll paid a shareholder in the year, or `null` when the shareholder is not a
 * worker of the company or has no salary record in the year.
 */
export function shareholderPayrollSalary(
  shareholder: ShareholderWorkerKey,
  payroll: ShareholderPayrollData,
): ShareholderPayrollSalary | null {
  const worker = findShareholderWorker(shareholder, payroll.workers);
  return (worker && payroll.salariesByWorker.get(worker.business_id)) ?? null;
}
