import { getRules } from '@accounter/israeli-payroll';
import { isValidIsraeliId } from '@accounter/israeli-payroll-forms';
import type { RecordedFormMonth } from './form106-salary-records.helper.js';
import { nextMonth, type YearMonth } from './month.helper.js';
import { engineGender } from './payroll-engine.js';
import {
  maritalStatusOf,
  splitName,
  surtaxNotRecorded,
  taxCoordinationOf,
  type Form126Worker,
  type FormWorker,
} from './payroll-forms.js';

/**
 * What Form 126 cannot say. A salary record holds less than a payslip, so for months paid outside
 * payroll runs some fields stay empty or are only partly known. Each warning names the field and the
 * workers and months to check, so nothing is filled with a guess in silence.
 */

/** Months as ranges: `2026-01 to 2026-03, 2026-07`. */
export function describeMonths(months: readonly YearMonth[]): string {
  const ranges: { from: YearMonth; to: YearMonth }[] = [];
  for (const month of [...new Set(months)].sort()) {
    const last = ranges.at(-1);
    if (last && nextMonth(last.to) === month) {
      last.to = month;
    } else {
      ranges.push({ from: month, to: month });
    }
  }
  return ranges.map(({ from, to }) => (from === to ? from : `${from} to ${to}`)).join(', ');
}

/**
 * The details of a worker that every employee record of the file needs and the worker does not have
 * on file. The file cannot be written without them.
 */
export function missingForm126Details(worker: FormWorker): string[] {
  const { firstName, lastName } = splitName(worker);
  return [
    ...(worker.nationalId && isValidIsraeliId(worker.nationalId) ? [] : ['a valid ID number']),
    ...(firstName ? [] : ['first name']),
    ...(lastName ? [] : ['last name']),
    ...(engineGender(worker.gender) ? [] : ['gender']),
    ...(maritalStatusOf(worker.maritalStatus) ? [] : ['marital status']),
    ...(worker.birthDate ? [] : ['birth date']),
  ];
}

/** Why a worker who has only salary records in the year is not in the form. */
export function leftOutOfForm126Warning(params: {
  worker: FormWorker;
  missing: readonly string[];
  months: readonly YearMonth[];
}): string {
  return `${params.worker.name} is not in Form 126, so its totals leave out the salary records of ${describeMonths(params.months)}: enter the missing details of the worker (${params.missing.join('; ')}).`;
}

/** A worker of the form, with what decides whether a field of a recorded month is known. */
export interface Form126CoverageEntry extends Form126Worker {
  /**
   * The rate of the disability insurance (Hebrew: אובדן כושר עבודה) in the pension account of a
   * month; null when no account is on file for it.
   */
  disabilityRateOfMonth: (month: YearMonth) => number | null;
}

/** The fields of the form that the workers' stored data does not fill, one warning per field. */
export function form126Warnings(params: {
  year: number;
  workers: readonly Form126CoverageEntry[];
}): string[] {
  const { year, workers } = params;
  /** `Name (months)` of the workers with recorded months that `isUnknown` picks; null for none */
  const recordedMonthsWhere = (
    isUnknown: (month: RecordedFormMonth, entry: Form126CoverageEntry) => boolean,
  ): string | null =>
    workers
      .map(entry => {
        const months = entry.recordedMonths.filter(month => isUnknown(month, entry));
        return months.length
          ? `${entry.worker.name} (${describeMonths(months.map(m => m.month))})`
          : null;
      })
      .filter(line => line !== null)
      .join('; ') || null;

  const warnings: string[] = [];

  const imputed = recordedMonthsWhere(m => m.otherImputed >= 1);
  if (imputed) {
    warnings.push(
      `Field 27 (car use value) leaves out the months taken from salary records, which keep one total of the imputed income: the value of a car in it is in field 26. Check: ${imputed}.`,
    );
  }

  const insured = recordedMonthsWhere(
    (m, entry) => m.pensionEmployer > 0 && entry.disabilityRateOfMonth(m.month) !== 0,
  );
  if (insured) {
    warnings.push(
      `Field 95 (disability insurance paid by the employer) leaves out the months taken from salary records, which keep it in one amount with the pension deposit: any such insurance is in field 86. Check: ${insured}.`,
    );
  }

  const surtaxed = recordedMonthsWhere((_, entry) => surtaxNotRecorded(entry));
  if (surtaxed) {
    warnings.push(
      `Field 117 (surtax) is empty: the pay passes the surtax threshold, and salary records keep one amount of income tax. Check: ${surtaxed}.`,
    );
  }

  const spread = recordedMonthsWhere(
    m =>
      m.oneOffPay > 0 &&
      m.taxableSalary >
        getRules(m.month, { allowFallbackToLatestYear: true }).bituachLeumi.maxInsurable,
  );
  if (spread) {
    warnings.push(
      `Fields 126 and 127 (pay up to and above the Bituach Leumi ceiling) count a bonus or convalescence pay in the month it was paid: a salary record does not say which months it was spread to. Check: ${spread}.`,
    );
  }

  const uncoordinated = recordedMonthsWhere(
    (_, entry) =>
      (!entry.taxProfile || entry.taxProfile.hasOtherIncome) && taxCoordinationOf(entry) === 'no',
  );
  if (uncoordinated) {
    warnings.push(
      `Field 115 (tax coordination) says the tax was not coordinated, but salary records do not keep whether it was. Check: ${uncoordinated}.`,
    );
  }

  const basicPoints = recordedMonthsWhere((_, entry) => !entry.taxProfile);
  if (basicPoints) {
    warnings.push(
      `Fields 77 and 78 (credit points) hold only the basic points in the months taken from salary records, because there is no tax profile (Form 101) for ${year}. Check: ${basicPoints}.`,
    );
  }

  // the laws of 2024 and 2025 that took a convalescence day off the pay
  const reduced = year === 2024 || year === 2025 ? recordedMonthsWhere(() => true) : null;
  if (reduced) {
    warnings.push(
      `Fields 50 and 51ב (the convalescence pay reduction of ${year}) are empty: salary records do not keep it. Check: ${reduced}.`,
    );
  }

  const married = workers
    .filter(({ worker }) => maritalStatusOf(worker.maritalStatus) === 'married')
    .map(({ worker }) => worker.name)
    .join('; ');
  if (married) {
    warnings.push(
      `Fields 19 to 21 (the ID number, name and birth date of the spouse) are empty, because they are not kept. Check: ${married}.`,
    );
  }

  const noProfile = workers
    .filter(entry => !entry.taxProfile)
    .map(entry => entry.worker.name)
    .join('; ');
  if (noProfile) {
    warnings.push(
      `Field 122ה (Form 101) is empty and field 22 (job type) says a sole job, because there is no tax profile (Form 101) for ${year}. Check: ${noProfile}.`,
    );
  }

  return warnings;
}
