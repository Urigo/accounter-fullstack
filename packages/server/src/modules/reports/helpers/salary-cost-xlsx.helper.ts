import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  employerCostBreakdownOfSalaryRecord,
  employerCostOfSalaryRecord,
  monthsWithSalaryRecords,
  weightedHeadcount,
} from '../../salaries/helpers/employer-cost.helper.js';
import type { IGetSalaryRecordsByEmployerAndYearsResult } from '../../salaries/types.js';
import { xlsxSheet, type XlsxColumn, type XlsxSheet } from './report-xlsx.helper.js';

/*
 * What each employee cost the employer in a year, as an Excel workbook:
 *
 * - "By employee": one row per employee, with the year's totals
 * - "By month": one row per salary record, so a total can be traced to its months
 *
 * The parts of the cost and their sum come from `employer-cost.helper.ts`, which the salary ledger
 * and form 973 use too. No ID number, bank account or address: the file is about cost, and it is
 * sent outside the company.
 */

type SalaryRecord = Pick<
  IGetSalaryRecordsByEmployerAndYearsResult,
  | 'month'
  | 'employee_id'
  | 'employee'
  | 'employment_type'
  | 'controlling_shareholder'
  | 'rnd_employee'
  | 'job_percentage'
  | 'base_salary'
  | 'global_additional_hours'
  | 'bonus'
  | 'gift'
  | 'recovery'
  | 'vacation_takeout'
  | 'reserve_duty_pay'
  | 'travel_and_subsistence'
  | 'social_security_amount_employer'
  | 'pension_employer_amount'
  | 'compensations_employer_amount'
  | 'training_fund_employer_amount'
>;

type EmployeeDates = {
  business_id: string;
  start_work_date: TimelessDateString | null;
  end_work_date: TimelessDateString | null;
};

export type SalaryCostInput = {
  year: number;
  currency: string;
  /** The salary records of the year; one record is one employee-month */
  records: readonly SalaryRecord[];
  employees: readonly EmployeeDates[];
  /** The names of the employees' accounts */
  entities: readonly { id: string; name: string }[];
};

const COST_PARTS = [
  ['Base salary', record => Number(record.base_salary ?? 0)],
  ['Additional hours', record => Number(record.global_additional_hours ?? 0)],
  ['Bonus', record => Number(record.bonus ?? 0)],
  ['Gift', record => Number(record.gift ?? 0)],
  ['Recovery', record => Number(record.recovery ?? 0)],
  ['Vacation takeout', record => Number(record.vacation_takeout ?? 0)],
  ['Reserve duty pay', record => Number(record.reserve_duty_pay ?? 0)],
  ['Travel and subsistence', record => Number(record.travel_and_subsistence ?? 0)],
  ['Gross salary', record => employerCostBreakdownOfSalaryRecord(record).salaryExpense],
  [
    'National insurance, employer',
    record => employerCostBreakdownOfSalaryRecord(record).socialSecurityEmployer,
  ],
  ['Pension, employer', record => employerCostBreakdownOfSalaryRecord(record).pensionEmployer],
  [
    'Severance, employer',
    record => employerCostBreakdownOfSalaryRecord(record).compensationsEmployer,
  ],
  [
    'Training fund, employer',
    record => employerCostBreakdownOfSalaryRecord(record).trainingFundEmployer,
  ],
  ['Total employer cost', record => employerCostOfSalaryRecord(record)],
] as const satisfies readonly (readonly [string, (record: SalaryRecord) => number])[];

/** A row that stands for one or more salary records, whose amounts it adds up */
type CostRow = {
  name: string;
  records: readonly SalaryRecord[];
  isTotal?: boolean;
};

/** One amount column per part of the cost */
function costColumns(currency: string): XlsxColumn<CostRow>[] {
  return COST_PARTS.map(([heading, amount]) => ({
    heading: `${heading} (${currency})`,
    width: 15,
    kind: 'amount',
    value: row => row.records.reduce((sum, record) => sum + amount(record), 0),
  }));
}

function yesNo(value: boolean | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return value ? 'Yes' : 'No';
}

export function salaryCostSheets({
  year,
  currency,
  records,
  employees,
  entities,
}: SalaryCostInput): XlsxSheet[] {
  const names = new Map(entities.map(({ id, name }) => [id, name]));
  const employeesById = new Map(employees.map(employee => [employee.business_id, employee]));
  const nameOf = (record: SalaryRecord) =>
    names.get(record.employee_id) ?? record.employee ?? record.employee_id;

  const byEmployee = [...Map.groupBy(records, record => record.employee_id).values()]
    .map((employeeRecords): CostRow => ({
      name: nameOf(employeeRecords[0]),
      records: employeeRecords,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const byMonth = byEmployee.flatMap(({ name, records: employeeRecords }) =>
    employeeRecords
      .toSorted((a, b) => a.month.localeCompare(b.month))
      .map((record): CostRow => ({ name, records: [record] })),
  );
  const totals: CostRow = { name: 'Total', records, isTotal: true };

  /** The one employee of a row, which the row of the totals does not have */
  const employeeOf = (row: CostRow) => (row.isTotal ? undefined : row.records[0]);
  const datesOf = (row: CostRow) => employeesById.get(employeeOf(row)?.employee_id ?? '');

  return [
    xlsxSheet<CostRow>({
      name: 'By employee',
      columns: [
        { heading: 'Employee', width: 28, kind: 'text', value: row => row.name },
        {
          heading: 'Employee account ID',
          width: 38,
          kind: 'text',
          value: row => employeeOf(row)?.employee_id,
        },
        {
          heading: 'Employment type',
          width: 14,
          kind: 'text',
          value: row => employeeOf(row)?.employment_type,
        },
        {
          heading: 'R&D employee',
          width: 11,
          kind: 'text',
          value: row => yesNo(employeeOf(row)?.rnd_employee),
        },
        {
          heading: 'Controlling shareholder',
          width: 13,
          kind: 'text',
          value: row => yesNo(employeeOf(row)?.controlling_shareholder),
        },
        {
          heading: 'Start date',
          width: 12,
          kind: 'date',
          value: row => datesOf(row)?.start_work_date,
        },
        {
          heading: 'End date',
          width: 12,
          kind: 'date',
          value: row => datesOf(row)?.end_work_date,
        },
        {
          heading: 'Months with a salary record',
          width: 13,
          kind: 'integer',
          value: row => monthsWithSalaryRecords(row.records, year),
        },
        {
          heading: 'Full-time positions in the year',
          width: 14,
          kind: 'number',
          value: row => {
            const headcount = weightedHeadcount(row.records, year);
            return headcount === null ? null : Math.round(headcount * 100) / 100;
          },
        },
        ...costColumns(currency),
      ],
      rows: [...byEmployee, totals],
      isBold: row => row.isTotal ?? false,
    }),
    xlsxSheet<CostRow>({
      name: 'By month',
      columns: [
        { heading: 'Employee', width: 28, kind: 'text', value: row => row.name },
        { heading: 'Month', width: 10, kind: 'text', value: row => employeeOf(row)?.month },
        {
          heading: 'Job percentage',
          width: 11,
          kind: 'percent',
          value: row => {
            const percentage = employeeOf(row)?.job_percentage;
            return percentage === undefined ? null : Number(percentage) / 100;
          },
        },
        ...costColumns(currency),
      ],
      rows: [...byMonth, totals],
      isBold: row => row.isTotal ?? false,
    }),
  ];
}
