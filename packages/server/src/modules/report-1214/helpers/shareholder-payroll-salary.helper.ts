import {
  employerCostBreakdownOfSalaryRecord,
  salaryMonthYear,
  type EmployerCostRecord,
} from '../../salaries/helpers/employer-cost.helper.js';
import { normalizeIdNumber, SHARED_PLACEHOLDER_ID_NUMBERS } from './shareholders.helper.js';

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

/** The parts of a shareholder row that pick its workers. */
export interface ShareholderWorkerKey {
  idNumber: string;
  businessId: string | null;
}

/** The payroll data of an owner and tax year the shareholder salaries are read from. */
export interface ShareholderPayrollData {
  workers: ReadonlyArray<ShareholderWorker>;
  /** {@link payrollSalariesByWorker} of the year. */
  salariesByWorker: ReadonlyMap<string, ShareholderPayrollSalary>;
}

/** What payroll says about one shareholder row, once the whole list is resolved. */
export interface ShareholderPayrollMatch {
  /**
   * The gross salary payroll paid the shareholder in the year: the sum over `paidWorkerIds`.
   * `null` when the shareholder is not a worker of the company, has no salary record in the year,
   * or its worker is counted for another row.
   */
  salary: ShareholderPayrollSalary | null;
  /** The row's workers that have a salary record in the year. More than one: they were added up. */
  paidWorkerIds: string[];
  /**
   * The paid worker the row is linked to, when it is one of `paidWorkerIds`, with its national ID
   * as shareholders store ID numbers (`null` when it has none that can be compared).
   */
  linkedWorker?: { workerId: string; nationalId: string | null };
  /**
   * A paid worker of this row that is counted for another row instead (the row linked to it, else
   * the first row with it), and what made it this row's: the row's business link or its ID number.
   * That worker's salary is not in `salary`.
   */
  countedElsewhere?: { row: number; by: 'link' | 'idNumber' };
}

/**
 * A worker's national ID as shareholders store ID numbers: digits, zero-padded to 9. What payroll
 * IDs are typed or pasted with is ignored: spaces, dashes of any kind, and invisible format
 * characters such as the right-to-left mark of Hebrew text. `null` for anything else (a passport
 * number with letters, say), which no shareholder ID can equal.
 */
export function normalizeWorkerNationalId(nationalId: string | null): string | null {
  return nationalId == null
    ? null
    : normalizeIdNumber(nationalId.replace(/[\s\p{Pd}\p{Cf}]/gu, ''));
}

/**
 * Whether an ID number names one person, so a worker can be matched by it. All zeros (a blank or
 * 0 typed as an ID) and the form's shared placeholders (not registered in Israel, public holding)
 * name nobody.
 */
function isMatchableIdNumber(idNumber: string): boolean {
  return !/^0*$/.test(idNumber) && !SHARED_PLACEHOLDER_ID_NUMBERS.has(idNumber);
}

/**
 * The payroll salary of every shareholder of an owner and year, by the row's position. The whole
 * list is resolved together, so no worker's salary is reported on two rows:
 *
 * - A row takes the worker whose business it is linked to, and every worker with its ID number
 *   (compared zero-padded to 9 digits; all-zero and placeholder IDs are never compared).
 * - A worker linked to a row is not matched by another row's ID number, and a worker already
 *   counted for a row is not counted again: the other row gets `countedElsewhere`.
 * - Several workers of one row (two worker records of one person, say) are added up.
 */
export function resolveShareholderPayrollSalaries(
  shareholders: ReadonlyArray<ShareholderWorkerKey>,
  payroll: ShareholderPayrollData,
): ShareholderPayrollMatch[] {
  const nationalIdOfWorker = new Map<string, string | null>();
  const workerIdsByNationalId = new Map<string, string[]>();
  for (const worker of payroll.workers) {
    if (nationalIdOfWorker.has(worker.business_id)) {
      continue;
    }
    const nationalId = normalizeWorkerNationalId(worker.national_id);
    nationalIdOfWorker.set(worker.business_id, nationalId);
    if (nationalId && isMatchableIdNumber(nationalId)) {
      const sameId = workerIdsByNationalId.get(nationalId) ?? [];
      sameId.push(worker.business_id);
      workerIdsByNationalId.set(nationalId, sameId);
    }
  }
  const isWorker = (businessId: string | null): businessId is string =>
    businessId != null && nationalIdOfWorker.has(businessId);

  // links first: the worker a row is linked to is that row's, whatever its ID number says
  const rowOfWorker = new Map<string, number>();
  for (const [index, { businessId }] of shareholders.entries()) {
    if (isWorker(businessId) && !rowOfWorker.has(businessId)) {
      rowOfWorker.set(businessId, index);
    }
  }

  return shareholders.map((shareholder, index) => {
    const linkedWorkerId = isWorker(shareholder.businessId) ? shareholder.businessId : undefined;
    const candidates = new Set<string>(linkedWorkerId ? [linkedWorkerId] : []);
    for (const workerId of workerIdsByNationalId.get(shareholder.idNumber) ?? []) {
      candidates.add(workerId);
    }

    const match: ShareholderPayrollMatch = { salary: null, paidWorkerIds: [] };
    for (const workerId of candidates) {
      const workerSalary = payroll.salariesByWorker.get(workerId);
      if (!workerSalary) {
        continue;
      }
      const row = rowOfWorker.get(workerId) ?? index;
      rowOfWorker.set(workerId, row);
      if (row !== index) {
        match.countedElsewhere ??= { row, by: workerId === linkedWorkerId ? 'link' : 'idNumber' };
        continue;
      }
      if (workerId === linkedWorkerId) {
        match.linkedWorker = { workerId, nationalId: nationalIdOfWorker.get(workerId) ?? null };
      }
      match.paidWorkerIds.push(workerId);
      match.salary = {
        salaryMonths1To9: (match.salary?.salaryMonths1To9 ?? 0) + workerSalary.salaryMonths1To9,
        salaryMonths10To12:
          (match.salary?.salaryMonths10To12 ?? 0) + workerSalary.salaryMonths10To12,
      };
    }
    return match;
  });
}
