import { toYearMonth } from '../dates.js';
import { roundTo } from '../money.js';
import type { Employee, PayslipResult } from '../types.js';
import { buildForm106, type Form106 } from './form106.js';

/**
 * Form 126 (annual report of withholding from salaries) as structured data, following the record
 * types of the Tax Authority's 126 file layout: 10 header, 20 per employee, 30 summary, 50 per
 * month. Writing the fixed-width file itself (966-byte records) is left to the caller.
 */
export interface Form126 {
  taxYear: number;
  /** Record 10. */
  header: { withholdingFileNumber?: string; employerName?: string; employeeCount: number };
  /** Record 20, one per employee. */
  employees: Array<
    Form106 & {
      /** 1 coordinated by the employer, 2 not coordinated, 3 coordinated by the assessing officer. */
      taxCoordination: 1 | 2 | 3;
    }
  >;
  /** Record 50, one per month that had payslips. */
  months: Array<{
    month: number;
    employeeCount: number;
    /** Gross pay, without benefits in kind and other imputed income. */
    totalSalaries: number;
    /** The month's taxable salaries, imputed income included: what record 50 and Form 102 report. */
    taxableSalaries: number;
    taxWithheld: number;
    /** What the month's Form 102 pays: the employees' deductions and the employer's share. */
    nationalInsuranceAndHealth: number;
  }>;
  /** Record 30. */
  summary: {
    totalSalaries: number;
    taxableSalaries: number;
    taxWithheld: number;
    nationalInsurance: number;
    health: number;
    employeeRecords: number;
  };
}

export function buildForm126(input: {
  taxYear: number;
  employer?: { name?: string; withholdingFileNumber?: string };
  employees: Array<{
    employee: Employee;
    payslips: PayslipResult[];
    taxCoordination?: 1 | 2 | 3;
    convalescenceReduction?: number;
  }>;
}): Form126 {
  const employees = input.employees.map(e => ({
    ...buildForm106({
      employee: e.employee,
      taxYear: input.taxYear,
      payslips: e.payslips,
      ...(input.employer ? { employer: input.employer } : {}),
      ...(e.convalescenceReduction === undefined
        ? {}
        : { convalescenceReduction: e.convalescenceReduction }),
    }),
    taxCoordination: e.taxCoordination ?? 2,
  }));
  const all = input.employees.flatMap(e =>
    e.payslips.filter(s => s.month.startsWith(`${input.taxYear}-`)),
  );
  const months: Form126['months'] = [];
  for (let m = 1; m <= 12; m++) {
    const slips = all.filter(s => s.month === toYearMonth(input.taxYear, m));
    if (!slips.length) continue;
    months.push({
      month: m,
      employeeCount: new Set(slips.map(s => s.employeeId)).size,
      totalSalaries: roundTo(
        slips.reduce((a, s) => a + s.gross, 0),
        2,
      ),
      taxableSalaries: roundTo(
        slips.reduce((a, s) => a + s.taxableIncome + s.reserveDutyPay, 0),
        2,
      ),
      taxWithheld: roundTo(
        slips.reduce((a, s) => a + s.incomeTax.amount, 0),
        2,
      ),
      nationalInsuranceAndHealth: roundTo(
        slips.reduce(
          (a, s) =>
            a + s.bituachLeumi.nationalInsurance + s.bituachLeumi.health + s.bituachLeumi.employer,
          0,
        ),
        2,
      ),
    });
  }
  const sum = (f: (x: Form106) => number) =>
    roundTo(
      employees.reduce((a, x) => a + f(x), 0),
      2,
    );
  return {
    taxYear: input.taxYear,
    header: {
      ...(input.employer?.withholdingFileNumber
        ? { withholdingFileNumber: input.employer.withholdingFileNumber }
        : {}),
      ...(input.employer?.name ? { employerName: input.employer.name } : {}),
      employeeCount: employees.length,
    },
    employees,
    months,
    summary: {
      totalSalaries: sum(x => x.other.grossPay),
      taxableSalaries: sum(x => x.values.salary),
      taxWithheld: sum(x => x.values.taxWithheld),
      nationalInsurance: sum(x => x.other.nationalInsurance),
      health: sum(x => x.other.healthInsurance),
      employeeRecords: employees.length,
    },
  };
}
