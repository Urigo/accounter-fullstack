// Every person, amount and company in these tests is made up. The repo is public: never put real
// payslip data here. Amounts are round illustrative numbers.
import type { Employee, FundTerms, PayslipInput, PayslipResult } from '../src/index.js';

export const man: Employee = {
  id: 'emp-a',
  gender: 'male',
  birthDate: '1990-06-15',
  startDate: '2019-03-01',
};
export const woman: Employee = {
  id: 'emp-b',
  gender: 'female',
  birthDate: '1992-02-10',
  startDate: '2018-09-01',
};

export const pension: FundTerms = { employeePct: 6, employerPct: 6.5, severancePct: 8.33 };
export const trainingFund: FundTerms = { employeePct: 2.5, employerPct: 7.5 };

export const months = (year: number, from = 1, to = 12): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${year}-${String(from + i).padStart(2, '0')}`);

/** A month of a plain monthly salary. */
export function salaryMonth(
  employee: Employee,
  month: string,
  base: number,
  extra: Partial<PayslipInput> = {},
): PayslipInput {
  return {
    employee,
    month,
    payItems: [{ code: 'BASE_SALARY', amount: base }],
    creditPoints: employee.gender === 'female' ? 2.75 : 2.25,
    ...extra,
  };
}

/** Warning codes, without the reminder that a single mid-year payslip has no year-to-date state. */
export const warningCodes = (slip: PayslipResult): string[] =>
  slip.warnings.map(w => w.code).filter(code => code !== 'YTD_MISSING');
