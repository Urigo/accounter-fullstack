import { sum, type IsoDate, type YearMonth } from '../common.js';
import { Validator } from '../validate.js';

/**
 * Bituach Leumi monthly per-employee report ("דיווח פרטני מקוון – קובץ 100 חודשי", section 355 of
 * the National Insurance Law after Amendment 219).
 *
 * Bituach Leumi does not publish the record layout of this file: it agreed it directly with payroll
 * software houses and service bureaus. So this is NOT the upload format. It writes the per-employee
 * data the report is documented to hold (income, deductions and employment data) as a CSV that a
 * person can check against Form 102 and key into Bituach Leumi's site, or that a future generator
 * of the real format can be fed from. See the README.
 */
export interface BituachLeumiMonthlyEmployee {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: IsoDate;
  employmentStartDate?: IsoDate;
  occupationType?: string;
  jobPercent?: number;
  workDays?: number;
  workHours?: number;
  regularWages: number;
  additionalPayments?: number;
  /** Wage differences for earlier months (שכר הפרשים). */
  wageDifferences?: number;
  /** Payments exempt from contributions (e.g. severance). */
  exemptPayments?: number;
  noticeInLieu?: number;
  /** Wages subject to contributions (gross for NI). */
  nationalInsuranceWages: number;
  /** Part of the wages at the reduced rate. */
  reducedRateWages?: number;
  /** Part of the wages above the maximum insurable income. */
  aboveMaximumWages?: number;
  /** Employee NI deducted, health excluded. */
  nationalInsurance: number;
  /** Health insurance deducted. */
  healthInsurance: number;
  vacationDays?: number;
  sickDays?: number;
  employerType?: 'main' | 'secondary';
  controllingShareholder?: boolean;
  termination?: { date: IsoDate; reason?: string };
}

export interface BituachLeumiMonthlyData {
  month: YearMonth;
  employer: { name: string; deductionFileNumber: string; nationalInsuranceFileNumber?: string };
  employees: BituachLeumiMonthlyEmployee[];
}

/** Columns of the CSV, in order: key, Hebrew header. */
export const BITUACH_LEUMI_MONTHLY_COLUMNS = [
  ['month', 'חודש שכר'],
  ['deductionFile', 'תיק ניכויים'],
  ['id', 'מספר זהות'],
  ['lastName', 'שם משפחה'],
  ['firstName', 'שם פרטי'],
  ['birthDate', 'תאריך לידה'],
  ['employmentStartDate', 'תחילת העסקה'],
  ['occupationType', 'סוג עיסוק'],
  ['jobPercent', 'אחוז משרה'],
  ['workDays', 'ימי עבודה'],
  ['workHours', 'שעות עבודה'],
  ['regularWages', 'שכר רגיל'],
  ['additionalPayments', 'תשלומים נוספים'],
  ['wageDifferences', 'הפרשי שכר'],
  ['exemptPayments', 'תשלומים פטורים'],
  ['noticeInLieu', 'תמורת הודעה מוקדמת'],
  ['nationalInsuranceWages', 'שכר חייב בביטוח לאומי'],
  ['reducedRateWages', 'שכר בשיעור מופחת'],
  ['aboveMaximumWages', 'שכר מעל המקסימום'],
  ['nationalInsurance', 'ביטוח לאומי שנוכה'],
  ['healthInsurance', 'ביטוח בריאות שנוכה'],
  ['vacationDays', 'ימי חופשה'],
  ['sickDays', 'ימי מחלה'],
  ['employerType', 'מעסיק עיקרי / משני'],
  ['controllingShareholder', 'בעל שליטה'],
  ['terminationDate', 'תאריך סיום העסקה'],
  ['terminationReason', 'סיבת סיום'],
] as const;

export function validateBituachLeumiMonthly(data: BituachLeumiMonthlyData): void {
  const v = new Validator('Bituach Leumi monthly report');
  if (!v.object(data, 'data')) v.done();
  v.yearMonth(data.month, 'month');
  if (v.object(data.employer, 'employer')) {
    v.text(data.employer.name, 'employer.name');
    v.deductionFile(data.employer.deductionFileNumber, 'employer.deductionFileNumber');
  }
  if (!Array.isArray(data.employees) || data.employees.length === 0) {
    v.add('employees', 'must list at least one employee');
  } else {
    const seen = new Set<string>();
    for (const [i, employee] of data.employees.entries()) {
      const path = `employees[${i}]`;
      v.israeliId(employee.id, `${path}.id`);
      if (seen.has(employee.id)) v.add(`${path}.id`, `employee ${employee.id} appears twice`);
      seen.add(employee.id);
      v.text(employee.firstName, `${path}.firstName`);
      v.text(employee.lastName, `${path}.lastName`);
      v.date(employee.birthDate, `${path}.birthDate`);
      v.date(employee.employmentStartDate, `${path}.employmentStartDate`, { required: false });
      v.percent(employee.jobPercent, `${path}.jobPercent`);
      for (const key of [
        'regularWages',
        'nationalInsuranceWages',
        'nationalInsurance',
        'healthInsurance',
      ] as const) {
        v.amount(employee[key], `${path}.${key}`, { required: true, allowNegative: true });
      }
      for (const key of [
        'additionalPayments',
        'wageDifferences',
        'exemptPayments',
        'noticeInLieu',
        'reducedRateWages',
        'aboveMaximumWages',
      ] as const) {
        v.amount(employee[key], `${path}.${key}`, { allowNegative: true });
      }
      if (employee.termination) v.date(employee.termination.date, `${path}.termination.date`);
    }
  }
  v.done();
}

/** Totals to compare with Form 102 (employee deductions only; Form 102 adds the employer's share). */
export function bituachLeumiMonthlyTotals(data: BituachLeumiMonthlyData): {
  employees: number;
  nationalInsuranceWages: number;
  nationalInsurance: number;
  healthInsurance: number;
} {
  return {
    employees: data.employees.length,
    nationalInsuranceWages: sum(data.employees.map(e => e.nationalInsuranceWages)),
    nationalInsurance: sum(data.employees.map(e => e.nationalInsurance)),
    healthInsurance: sum(data.employees.map(e => e.healthInsurance)),
  };
}

const csvCell = (value: string | number | boolean | undefined): string => {
  if (value === undefined) return '';
  const text =
    typeof value === 'number'
      ? Number.isInteger(value)
        ? String(value)
        : value.toFixed(2)
      : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * Writes the monthly per-employee Bituach Leumi data as CSV (UTF-8, CR LF, a header row in Hebrew,
 * one row per employee and a totals row). Not the official upload format; see the module comment.
 */
export function generateBituachLeumiMonthlyFile(data: BituachLeumiMonthlyData): string {
  validateBituachLeumiMonthly(data);
  const deductionFile =
    data.employer.nationalInsuranceFileNumber ?? data.employer.deductionFileNumber;
  const rows = data.employees.map(employee => {
    const record: Record<
      (typeof BITUACH_LEUMI_MONTHLY_COLUMNS)[number][0],
      string | number | boolean | undefined
    > = {
      month: data.month,
      deductionFile,
      id: employee.id.padStart(9, '0'),
      lastName: employee.lastName,
      firstName: employee.firstName,
      birthDate: employee.birthDate,
      employmentStartDate: employee.employmentStartDate,
      occupationType: employee.occupationType,
      jobPercent: employee.jobPercent,
      workDays: employee.workDays,
      workHours: employee.workHours,
      regularWages: employee.regularWages,
      additionalPayments: employee.additionalPayments,
      wageDifferences: employee.wageDifferences,
      exemptPayments: employee.exemptPayments,
      noticeInLieu: employee.noticeInLieu,
      nationalInsuranceWages: employee.nationalInsuranceWages,
      reducedRateWages: employee.reducedRateWages,
      aboveMaximumWages: employee.aboveMaximumWages,
      nationalInsurance: employee.nationalInsurance,
      healthInsurance: employee.healthInsurance,
      vacationDays: employee.vacationDays,
      sickDays: employee.sickDays,
      employerType:
        employee.employerType === 'secondary'
          ? 'משני'
          : employee.employerType === 'main'
            ? 'עיקרי'
            : undefined,
      controllingShareholder:
        employee.controllingShareholder === undefined
          ? undefined
          : employee.controllingShareholder
            ? 'כן'
            : 'לא',
      terminationDate: employee.termination?.date,
      terminationReason: employee.termination?.reason,
    };
    return BITUACH_LEUMI_MONTHLY_COLUMNS.map(([key]) => csvCell(record[key])).join(',');
  });
  const totals = bituachLeumiMonthlyTotals(data);
  const totalRow = BITUACH_LEUMI_MONTHLY_COLUMNS.map(([key]) => {
    if (key === 'month') return csvCell(data.month);
    if (key === 'lastName') return csvCell('סה"כ');
    if (key === 'nationalInsuranceWages') return csvCell(totals.nationalInsuranceWages);
    if (key === 'nationalInsurance') return csvCell(totals.nationalInsurance);
    if (key === 'healthInsurance') return csvCell(totals.healthInsurance);
    return '';
  }).join(',');
  const header = BITUACH_LEUMI_MONTHLY_COLUMNS.map(([, label]) => csvCell(label)).join(',');
  return [header, ...rows, totalRow].join('\r\n') + '\r\n';
}
