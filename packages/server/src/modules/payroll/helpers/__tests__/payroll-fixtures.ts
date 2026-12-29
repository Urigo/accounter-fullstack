import type { YearMonth } from '../month.helper.js';
import type { EngineTaxProfile, EngineWorkerMonth } from '../payroll-engine.js';
import type { FormWorker, PayrollEmployer, PayrollFund } from '../payroll-forms.js';

/** Synthetic payroll data for the helper tests. Every person and number here is made up. */

export const OWNER_ID = '00000000-0000-4000-8000-0000000000aa';
export const WORKER_ID = '00000000-0000-4000-8000-000000000001';
export const SECOND_WORKER_ID = '00000000-0000-4000-8000-000000000002';
export const PENSION_FUND_ID = '00000000-0000-4000-8000-0000000000f1';
export const TRAINING_FUND_ID = '00000000-0000-4000-8000-0000000000f2';

/** An id that passes the Israeli ID check digit: `prefix` (8 digits) and its check digit. */
export function validIsraeliId(prefix: string): string {
  const digits = prefix.padStart(8, '0');
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    let product = Number(digits[i]) * ((i % 2) + 1);
    if (product > 9) product -= 9;
    sum += product;
  }
  return `${digits}${(10 - (sum % 10)) % 10}`;
}

export function taxProfile(overrides: Partial<EngineTaxProfile> = {}): EngineTaxProfile {
  return {
    maritalStatus: 'MARRIED',
    spouseHasIncome: true,
    singleParent: false,
    soleParent: false,
    childMaintenancePercent: null,
    combatReserveDaysPreviousYear: null,
    children: [],
    disabled: false,
    newImmigrantSince: null,
    returningResidentSince: null,
    dischargedSoldierRelease: null,
    militaryServiceMonths: null,
    degrees: [],
    eligibleTown: null,
    eligibleTownSince: null,
    paysAlimony: false,
    mainEmployer: true,
    hasOtherIncome: false,
    otherIncomeKind: null,
    coordinationCertificates: [],
    authorityCreditPoints: null,
    ...overrides,
  };
}

export function workerMonth(
  overrides: Partial<Omit<EngineWorkerMonth, 'terms' | 'inputs'>> & {
    terms?: Partial<EngineWorkerMonth['terms']>;
    inputs?: Partial<EngineWorkerMonth['inputs']>;
  } = {},
): EngineWorkerMonth {
  const { terms, inputs, ...rest } = overrides;
  return {
    workerId: WORKER_ID,
    month: '2026-01' as YearMonth,
    birthDate: '1990-05-10',
    gender: 'male',
    israelResident: true,
    controllingShareholder: false,
    startDate: '2024-01-01',
    endDate: null,
    pension: {
      fundId: PENSION_FUND_ID,
      employeeRate: 6,
      employerRate: 6.5,
      severanceRate: 8.33,
      disabilityRate: 0,
      section14: true,
      section14Coverage: 100,
      salaryCap: null,
    },
    trainingFund: {
      fundId: TRAINING_FUND_ID,
      employeeRate: 2.5,
      employerRate: 7.5,
      severanceRate: 0,
      disabilityRate: 0,
      section14: false,
      section14Coverage: null,
      salaryCap: null,
    },
    taxProfile: taxProfile(),
    ...rest,
    terms: {
      payBasis: 'MONTHLY',
      baseSalary: 12_000,
      jobPercentage: 100,
      workDaysPerWeek: 5,
      globalOvertimeAmount: 0,
      globalOvertimePensionable: false,
      allowances: [],
      benefits: [],
      ...terms,
    },
    inputs: {
      workDays: 21,
      workHours: null,
      vacationDays: 0,
      sickDays: 0,
      reserveDays: 0,
      payItems: [],
      benefitValues: [],
      otherEmployerSalary: null,
      otherEmployerTax: null,
      reserveDutyPay: null,
      ...inputs,
    },
  };
}

export function employer(overrides: Partial<PayrollEmployer> = {}): PayrollEmployer {
  return {
    id: OWNER_ID,
    name: 'Example Software Ltd',
    companyId: validIsraeliId('51555555'),
    address: 'Example Street 1',
    city: 'Tel Aviv',
    zipCode: '6100000',
    phone: '03-5555555',
    email: 'payroll@example.com',
    settings: {
      deductionFileNumber: '912345678',
      nationalInsuranceFileNumber: null,
      masavInstitutionCode: '12345678',
      masavSenderCode: '12345',
      contact: {
        firstName: 'Dana',
        lastName: 'Example',
        phone: '035555555',
        mobile: '0525555555',
        email: 'payroll@example.com',
      },
      bank: { bankNumber: 12, branchNumber: 600, accountNumber: '123456' },
    },
    ...overrides,
  };
}

export function formWorker(overrides: Partial<FormWorker> = {}): FormWorker {
  return {
    id: WORKER_ID,
    firstName: 'Noa',
    lastName: 'Example',
    name: 'Noa Example',
    nationalId: validIsraeliId('12345678'),
    birthDate: '1990-05-10',
    gender: 'male',
    maritalStatus: 'MARRIED',
    address: 'Example Street 2, Haifa',
    phone: '0521111111',
    email: 'noa@example.com',
    startDate: '2024-01-01',
    endDate: null,
    israelResident: true,
    controllingShareholder: false,
    kibbutzMember: false,
    healthFund: 'Clalit',
    jobPercentage: 100,
    pensionPolicyNumber: 'P-1',
    trainingFundPolicyNumber: 'T-1',
    bankAccount: { bankNumber: 12, branchNumber: 601, accountNumber: 222333 },
    ...overrides,
  };
}

export const funds: PayrollFund[] = [
  {
    id: PENSION_FUND_ID,
    name: 'Example Pension',
    otsarId: '512',
    managingCompanyId: validIsraeliId('51000001'),
    type: 'pension',
  },
  {
    id: TRAINING_FUND_ID,
    name: 'Example Training Fund',
    otsarId: '1234',
    managingCompanyId: validIsraeliId('51000002'),
    type: 'training_fund',
  },
];
