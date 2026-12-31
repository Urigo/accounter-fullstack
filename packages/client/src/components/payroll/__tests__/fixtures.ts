/** Synthetic payroll data for the screens' tests. No real people. */

export function payslipFixture(overrides: {
  id: string;
  workerId: string;
  name: string;
  gross?: number;
  month?: string;
  reimbursements?: number;
  voluntaryDeductions?: number;
  /** how many months of the tax year the year-to-date amounts count */
  monthsCounted?: number;
}): Record<string, unknown> {
  const gross = overrides.gross ?? 20_000;
  const reimbursements = overrides.reimbursements ?? 0;
  const voluntaryDeductions = overrides.voluntaryDeductions ?? 0;
  return {
    __typename: 'Payslip',
    id: overrides.id,
    workerId: overrides.workerId,
    month: overrides.month ?? '2026-11',
    gross,
    taxableIncome: gross - 1000,
    insurableIncome: gross,
    incomeTax: 2000,
    nationalInsuranceEmployee: 1100,
    nationalInsuranceEmployer: 1300,
    healthInsurance: 900,
    pensionEmployee: 1200,
    pensionEmployer: 1300,
    severance: 1660,
    trainingFundEmployee: 500,
    trainingFundEmployer: 1500,
    imputedIncome: 0,
    creditPoints: 2.25,
    vacationBalance: 12,
    sickBalance: 30,
    net: gross - 5700,
    reimbursements,
    voluntaryDeductions,
    netToPay: gross - 5700 + reimbursements - voluntaryDeductions,
    employerCost: gross + 5760,
    warnings: [],
    earnings: [{ code: 'BASE', label: 'Base salary', amount: gross, quantity: null, rate: null }],
    benefits: [],
    deductions: [],
    employerContributions: [],
    ytd: {
      taxYear: 2026,
      months: overrides.monthsCounted ?? 11,
      gross: gross * 11,
      taxableIncome: 0,
      incomeTax: 0,
      nationalInsuranceEmployee: 0,
      healthInsurance: 0,
      pensionEmployee: 0,
      trainingFundEmployee: 0,
      imputedIncome: 0,
    },
    worker: { id: overrides.workerId, name: overrides.name, controllingShareholder: false },
  };
}

export const totalsFixture = {
  workerCount: 2,
  gross: 45_000,
  net: 33_600,
  netToPay: 33_600,
  employerCost: 56_520,
  incomeTax: 4000,
  nationalInsuranceEmployee: 2200,
  nationalInsuranceEmployer: 2600,
  healthInsurance: 1800,
  pensionEmployee: 2400,
  pensionEmployer: 2600,
  severance: 3320,
  trainingFundEmployee: 1000,
  trainingFundEmployer: 3000,
  form102: {
    employeeCount: 2,
    controllingShareholderCount: 0,
    nationalInsuranceBase: 45_000,
    nationalInsuranceEmployee: 2200,
    nationalInsuranceEmployer: 2600,
    healthInsurance: 1800,
    incomeTax: 4000,
    totalContributions: 6600,
  },
};
