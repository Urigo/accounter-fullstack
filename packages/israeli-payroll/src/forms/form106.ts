import { monthOf, yearOf } from '../dates.js';
import { roundTo } from '../money.js';
import type { Employee, PayslipResult } from '../types.js';

/**
 * Form 106 field codes (Tax Authority Form 106, updated 12.2026). Each pair is the Form 1301 field
 * for the registered spouse / the other spouse.
 */
export const FORM_106_CODES = {
  /** Salary: all taxable employment income, incl. taxed employer deposits above the ceilings. */
  salary: ['158', '172'],
  /** Income tax withheld, including surtax. */
  taxWithheld: ['042', '042'],
  /** Employee pension deposits as a salaried member (section 45א credit). */
  employeePensionDeposits: ['045', '086'],
  /** Insured income: salary on which the employer made pension deposits. */
  insuredIncome: ['244', '245'],
  /** Employer pension deposits, severance included, disability insurance excluded. */
  employerPensionDeposits: ['248', '249'],
  /** Salary that training-fund deposits were made on. */
  trainingFundSalary: ['218', '219'],
  /** Convalescence-day value deducted from salary (2024-2025 laws). */
  convalescenceReduction: ['011', '012'],
} as const;

export type Form106Field = keyof typeof FORM_106_CODES;

export interface Form106 {
  taxYear: number;
  employee: { id: string; name?: string; nationalId?: string };
  employer?: { name?: string; withholdingFileNumber?: string };
  /** Months 1-12 with a payslip. */
  monthsWorked: number[];
  /** Values keyed by the Form 106 / 1301 field code. */
  fields: Record<string, number>;
  /** The same values by name. */
  values: Record<Form106Field, number>;
  /** Amounts printed on the form without a 1301 code. */
  other: {
    grossPay: number;
    reserveDutyPay: number;
    nationalInsurance: number;
    healthInsurance: number;
    creditPoints: number;
    creditPointsValue: number;
    trainingFundEmployee: number;
    trainingFundEmployer: number;
    disabilityInsuranceEmployer: number;
    severanceEmployer: number;
    surtax: number;
  };
}

/**
 * Form 106 data for one employee and tax year, from that year's payslips. `spouse` picks the code
 * of the other spouse in each pair.
 */
export function buildForm106(input: {
  employee: Employee;
  taxYear: number;
  payslips: PayslipResult[];
  employer?: { name?: string; withholdingFileNumber?: string };
  spouse?: 'registered' | 'other';
  /** Convalescence reduction deducted in the year (2024-2025). */
  convalescenceReduction?: number;
}): Form106 {
  const slips = input.payslips
    .filter(s => s.employeeId === input.employee.id && yearOf(s.month) === input.taxYear)
    .sort((a, b) => a.month.localeCompare(b.month));
  const sum = (f: (s: PayslipResult) => number) =>
    roundTo(
      slips.reduce((a, s) => a + f(s), 0),
      2,
    );
  const values: Record<Form106Field, number> = {
    // Reserve-duty pay paid through the employer is taxable salary.
    salary: sum(s => s.taxableIncome + s.reserveDutyPay),
    taxWithheld: sum(s => s.incomeTax.amount),
    employeePensionDeposits: sum(s => s.pension.employee),
    insuredIncome: sum(s => (s.pension.employer || s.pension.employee ? s.pension.wage : 0)),
    employerPensionDeposits: sum(s => s.pension.employer + s.pension.severance),
    trainingFundSalary: sum(s =>
      s.trainingFund.employer || s.trainingFund.employee ? s.trainingFund.wage : 0,
    ),
    convalescenceReduction: roundTo(input.convalescenceReduction ?? 0, 2),
  };
  const which = input.spouse === 'other' ? 1 : 0;
  const fields: Record<string, number> = {};
  for (const [name, codes] of Object.entries(FORM_106_CODES) as [
    Form106Field,
    readonly [string, string],
  ][]) {
    fields[codes[which]] = values[name];
  }
  const last = slips.at(-1);
  return {
    taxYear: input.taxYear,
    employee: {
      id: input.employee.id,
      ...(input.employee.name ? { name: input.employee.name } : {}),
      ...(input.employee.nationalId ? { nationalId: input.employee.nationalId } : {}),
    },
    ...(input.employer ? { employer: input.employer } : {}),
    monthsWorked: slips.map(s => monthOf(s.month)),
    fields,
    values,
    other: {
      grossPay: sum(s => s.gross),
      reserveDutyPay: sum(s => s.reserveDutyPay),
      nationalInsurance: sum(s => s.bituachLeumi.nationalInsurance),
      healthInsurance: sum(s => s.bituachLeumi.health),
      creditPoints: roundTo(
        slips.reduce((a, s) => a + s.creditPoints.points, 0),
        4,
      ),
      creditPointsValue: sum(s => s.creditPoints.value),
      trainingFundEmployee: sum(s => s.trainingFund.employee),
      trainingFundEmployer: sum(s => s.trainingFund.employer),
      disabilityInsuranceEmployer: sum(s => s.pension.disability),
      severanceEmployer: sum(s => s.pension.severance),
      surtax: last ? last.incomeTax.surtax : 0,
    },
  };
}
