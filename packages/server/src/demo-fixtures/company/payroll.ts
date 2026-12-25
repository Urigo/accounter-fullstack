import {
  payslipToSalaryRecord,
  type SalaryRecordFromPayslip,
} from '../../modules/payroll/helpers/finalize-mapping.helper.js';
import { sumPayslips } from '../../modules/payroll/helpers/payroll-calculation.helper.js';
import {
  calculateWorkerMonth,
  entitledCreditPoints,
  form102Totals,
  PAYROLL_RULES_VERSION,
  type EngineFund,
  type EngineTaxProfile,
  type EngineWorkerMonth,
  type PayslipResult,
} from '../../modules/payroll/helpers/payroll-engine.js';
import { buildYtdState } from '../../modules/payroll/helpers/ytd-state.helper.js';
import type { LeaveSalaryRow } from '../../modules/salaries/helpers/leave-balance.helper.js';
import {
  bankDay,
  demoId,
  inventedNumber,
  isoDate,
  round2,
  text,
  yearMonth,
  type DemoLocale,
  type Text,
} from './helpers.js';

/**
 * The demo company's payroll: four invented employees, and a finalized payroll run for each month.
 *
 * The payslips are not written out by hand. Each month goes through the server's own payroll
 * calculator (`modules/payroll/helpers`), from the state the month before left, exactly as
 * `PayrollCalculationProvider.calculateMonth` runs it; what is stored (the run, its payslips, the
 * salary records) is what `finalizePayrollRun` stores. So the payslips are right by the rules of
 * the year, the income tax accumulates over the year as it should, and the payments of the salary
 * charge are the payslips' own figures to the agora.
 */

/** The tax year the runs are in. The books cover the same year (see `company.ts`). */
const PAYROLL_YEAR = 2026;

/** The first month with no run yet: December is still open when the books stop. */
const FIRST_OPEN_MONTH = 12;

type FundRates = { employee: number; employer: number; severance: number };

type EmployeeSpec = {
  key: string;
  firstName: Text;
  lastName: Text;
  /** First eight digits of an invented identity number (`4…`: nobody has one). */
  identity: string;
  gender: 'male' | 'female';
  birthDate: string;
  startDate: string;
  role: Text;
  baseSalary: number;
  jobPercentage: number;
  trainingFund: boolean;
  maritalStatus: 'SINGLE' | 'MARRIED';
  /** Birth dates of the children who live with the employee. */
  children: string[];
  degree: { kind: 'BACHELOR' | 'MASTER'; completedOn: string } | null;
  /** Vacation and sick days carried in from before the books start. */
  opening: { vacation: number; sick: number };
  account: number;
};

const EMPLOYEES: EmployeeSpec[] = [
  {
    key: 'noa',
    firstName: text('Noa', 'נועה'),
    lastName: text('Shalev', 'שלו'),
    identity: '40012761',
    gender: 'female',
    birthDate: '1988-04-17',
    startDate: '2022-03-01',
    role: text('Engineering lead', 'ראש צוות פיתוח'),
    baseSalary: 24_000,
    jobPercentage: 100,
    trainingFund: true,
    maritalStatus: 'MARRIED',
    children: ['2019-09-02', '2022-06-21'],
    degree: null,
    opening: { vacation: 11.5, sick: 42 },
    account: 310_552,
  },
  {
    key: 'itai',
    firstName: text('Itai', 'איתי'),
    lastName: text('Dagan', 'דגן'),
    identity: '40028315',
    gender: 'male',
    birthDate: '1991-11-03',
    startDate: '2022-09-01',
    role: text('Senior developer', 'מפתח בכיר'),
    baseSalary: 21_500,
    jobPercentage: 100,
    trainingFund: true,
    maritalStatus: 'MARRIED',
    children: ['2023-02-11'],
    degree: null,
    opening: { vacation: 7, sick: 36 },
    account: 482_071,
  },
  {
    key: 'maya',
    firstName: text('Maya', 'מאיה'),
    lastName: text('Koren', 'קורן'),
    identity: '40035948',
    gender: 'female',
    birthDate: '1996-07-29',
    startDate: '2024-02-01',
    role: text('Developer', 'מפתחת'),
    baseSalary: 17_000,
    jobPercentage: 100,
    trainingFund: false,
    maritalStatus: 'SINGLE',
    children: [],
    degree: { kind: 'BACHELOR', completedOn: '2024-07-31' },
    opening: { vacation: 4.5, sick: 21 },
    account: 127_904,
  },
  {
    key: 'yonatan',
    firstName: text('Yonatan', 'יונתן'),
    lastName: text('Peretz', 'פרץ'),
    identity: '40041672',
    gender: 'male',
    birthDate: '1999-01-12',
    startDate: '2025-06-01',
    role: text('Support and QA, part time', 'תמיכה ובדיקות, משרה חלקית'),
    baseSalary: 9600,
    jobPercentage: 60,
    trainingFund: false,
    maritalStatus: 'SINGLE',
    children: [],
    degree: null,
    opening: { vacation: 3, sick: 6.5 },
    account: 905_338,
  },
];

const PENSION_RATES: FundRates = { employee: 6, employer: 6.5, severance: 8.33 };
const TRAINING_FUND_RATES: FundRates = { employee: 2.5, employer: 7.5, severance: 0 };

export interface DemoEmployee {
  key: string;
  /** The employee's business: the counterparty of the salary transfer. */
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  nationalId: string;
  gender: 'male' | 'female';
  birthDate: string;
  startDate: string;
  role: string;
  email: string;
  bank: { bankNumber: number; branchNumber: number; accountNumber: number };
  terms: { effectiveFrom: string; baseSalary: number; jobPercentage: number };
  funds: {
    kind: 'PENSION' | 'TRAINING_FUND';
    fundId: string;
    effectiveFrom: string;
    policyNumber: string;
    rates: FundRates;
    section14: boolean;
  }[];
  taxProfile: {
    taxYear: number;
    effectiveFrom: string;
    maritalStatus: 'SINGLE' | 'MARRIED';
    spouseHasIncome: boolean | null;
    children: {
      birthDate: string;
      inCustody: boolean;
      receivesChildAllowance: boolean;
      disabled: boolean;
    }[];
    degrees: { kind: 'BACHELOR' | 'MASTER'; completedOn: string }[];
    signedAt: string;
  };
  openingLeave: { asOfMonth: string; vacationDays: number; sicknessDays: number };
}

export interface DemoPayrollPayment {
  key: string;
  businessId: string;
  amount: number;
  date: string;
  description: Text;
}

export interface DemoPayrollMonth {
  month: `${number}-${number}`;
  monthNumber: number;
  /** The key of the salary charge (`demoId('charge', chargeKey)` is its id). */
  chargeKey: string;
  chargeId: string;
  runId: string;
  rulesVersion: string;
  /** What `payroll_runs.totals` holds. */
  totals: { totals: Record<string, unknown>; skippedWorkers: never[] };
  finalizedAt: string;
  payslips: {
    id: string;
    employeeId: string;
    gross: number;
    net: number;
    employerCost: number;
    result: PayslipResult;
  }[];
  salaries: SalaryRecordFromPayslip[];
  /** The bank transfers that pay the month: the nets, the funds and the authorities. */
  payments: DemoPayrollPayment[];
}

export interface DemoPayroll {
  employees: DemoEmployee[];
  funds: { id: string; type: 'pension' | 'training_fund' }[];
  employer: {
    deductionFileNumber: string;
    nationalInsuranceFileNumber: string;
    contactFirstName: string;
    contactLastName: string;
    contactEmail: string;
    bankNumber: number;
    branchNumber: number;
    accountNumber: string;
  };
  months: DemoPayrollMonth[];
}

export interface DemoPayrollOptions {
  ownerId: string;
  locale: DemoLocale;
  bankAccountId: string;
  pensionFundId: string;
  trainingFundId: string;
  socialSecurityBusinessId: string;
  taxDeductionsBusinessId: string;
  /** Whether a date is within the books. A month whose payments are not all in is left open. */
  upTo: (date: string) => boolean;
}

const toEngineFund = (fundId: string, rates: FundRates, section14: boolean): EngineFund => ({
  fundId,
  employeeRate: rates.employee,
  employerRate: rates.employer,
  severanceRate: rates.severance,
  disabilityRate: 0,
  section14,
  section14Coverage: null,
  salaryCap: null,
});

const toEngineTaxProfile = (profile: DemoEmployee['taxProfile']): EngineTaxProfile => ({
  maritalStatus: profile.maritalStatus,
  spouseHasIncome: profile.spouseHasIncome,
  singleParent: false,
  soleParent: false,
  childMaintenancePercent: null,
  combatReserveDaysPreviousYear: null,
  children: profile.children,
  disabled: false,
  newImmigrantSince: null,
  returningResidentSince: null,
  dischargedSoldierRelease: null,
  militaryServiceMonths: null,
  degrees: profile.degrees,
  eligibleTown: null,
  eligibleTownSince: null,
  paysAlimony: false,
  mainEmployer: true,
  hasOtherIncome: false,
  otherIncomeKind: null,
  coordinationCertificates: [],
  authorityCreditPoints: null,
});

/** The leave columns of a salary record, as the server reads them back from `salaries`. */
const toLeaveRow = (record: SalaryRecordFromPayslip): LeaveSalaryRow => ({
  month: record.month,
  job_percentage: record.jobPercentage,
  hours: record.hours,
  vacation_takeout: record.vacationTakeout,
  vacation_days_taken: record.vacationDaysTaken,
  vacation_days_accrued: record.vacationDaysAccrued,
  vacation_days_redeemed: record.vacationDaysRedeemed,
  vacation_days_balance: record.vacationDaysBalance,
  sickness_days_taken: record.sicknessDaysTaken,
  sickness_days_accrued: record.sicknessDaysAccrued,
  sickness_days_balance: record.sicknessDaysBalance,
});

export function buildDemoPayroll(options: DemoPayrollOptions): DemoPayroll {
  const { ownerId, locale } = options;
  const say = (value: Text): string => value[locale];

  const employees: DemoEmployee[] = EMPLOYEES.map(spec => {
    const firstName = say(spec.firstName);
    const lastName = say(spec.lastName);
    const firstOfYear = yearMonth(PAYROLL_YEAR, 1);
    return {
      key: spec.key,
      id: demoId('business', `employee:${spec.key}`),
      name: `${firstName} ${lastName}`,
      firstName,
      lastName,
      nationalId: inventedNumber(spec.identity),
      gender: spec.gender,
      birthDate: spec.birthDate,
      startDate: spec.startDate,
      role: say(spec.role),
      email: `${spec.key}@koralit.example`,
      // The same invented bank the company's own account is at.
      bank: { bankNumber: 99, branchNumber: 104, accountNumber: spec.account },
      terms: {
        effectiveFrom: spec.startDate.slice(0, 7),
        baseSalary: spec.baseSalary,
        jobPercentage: spec.jobPercentage,
      },
      funds: [
        {
          kind: 'PENSION' as const,
          fundId: options.pensionFundId,
          effectiveFrom: spec.startDate.slice(0, 7),
          policyNumber: `P-${spec.identity.slice(3)}`,
          rates: PENSION_RATES,
          section14: true,
        },
        ...(spec.trainingFund
          ? [
              {
                kind: 'TRAINING_FUND' as const,
                fundId: options.trainingFundId,
                effectiveFrom: spec.startDate.slice(0, 7),
                policyNumber: `S-${spec.identity.slice(3)}`,
                rates: TRAINING_FUND_RATES,
                section14: false,
              },
            ]
          : []),
      ],
      taxProfile: {
        taxYear: PAYROLL_YEAR,
        effectiveFrom: firstOfYear,
        maritalStatus: spec.maritalStatus,
        spouseHasIncome: spec.maritalStatus === 'MARRIED' ? true : null,
        children: spec.children.map(birthDate => ({
          birthDate,
          inCustody: true,
          receivesChildAllowance: spec.gender === 'female',
          disabled: false,
        })),
        degrees: spec.degree ? [spec.degree] : [],
        signedAt: isoDate(PAYROLL_YEAR, 1, 4),
      },
      openingLeave: {
        asOfMonth: yearMonth(PAYROLL_YEAR - 1, 12),
        vacationDays: spec.opening.vacation,
        sicknessDays: spec.opening.sick,
      },
    };
  });

  const workerMonthOf = (
    employee: DemoEmployee,
    month: `${number}-${number}`,
  ): EngineWorkerMonth => {
    const pension = employee.funds.find(fund => fund.kind === 'PENSION');
    const trainingFund = employee.funds.find(fund => fund.kind === 'TRAINING_FUND');
    return {
      workerId: employee.id,
      month,
      birthDate: employee.birthDate,
      gender: employee.gender,
      israelResident: true,
      controllingShareholder: false,
      startDate: employee.startDate,
      endDate: null,
      terms: {
        payBasis: 'MONTHLY',
        baseSalary: employee.terms.baseSalary,
        jobPercentage: employee.terms.jobPercentage,
        workDaysPerWeek: 5,
        globalOvertimeAmount: 0,
        globalOvertimePensionable: false,
        allowances: [],
        benefits: [],
      },
      pension: pension ? toEngineFund(pension.fundId, pension.rates, pension.section14) : null,
      trainingFund: trainingFund
        ? toEngineFund(trainingFund.fundId, trainingFund.rates, trainingFund.section14)
        : null,
      taxProfile: toEngineTaxProfile(employee.taxProfile),
      inputs: {
        workDays: null,
        workHours: null,
        vacationDays: 0,
        sickDays: 0,
        reserveDays: 0,
        payItems: [],
        benefitValues: [],
        otherEmployerSalary: null,
        otherEmployerTax: null,
        reserveDutyPay: null,
      },
    };
  };

  const months: DemoPayrollMonth[] = [];
  const history = new Map<
    string,
    { payslips: PayslipResult[]; salaries: SalaryRecordFromPayslip[] }
  >(employees.map(employee => [employee.id, { payslips: [], salaries: [] }]));

  for (let monthNumber = 1; monthNumber < FIRST_OPEN_MONTH; monthNumber++) {
    const month = yearMonth(PAYROLL_YEAR, monthNumber);
    const m = String(monthNumber).padStart(2, '0');
    const netsDate = bankDay(isoDate(PAYROLL_YEAR, monthNumber + 1, 9));
    const fundsDate = bankDay(isoDate(PAYROLL_YEAR, monthNumber + 1, 12));
    const authoritiesDate = bankDay(isoDate(PAYROLL_YEAR, monthNumber + 1, 15));
    if (![netsDate, fundsDate, authoritiesDate].every(options.upTo)) {
      break;
    }

    const chargeKey = `payroll:${m}`;
    const chargeId = demoId('charge', chargeKey);
    const payslips: PayslipResult[] = [];
    const salaries: SalaryRecordFromPayslip[] = [];
    for (const employee of employees) {
      const workerMonth = workerMonthOf(employee, month);
      const past = history.get(employee.id)!;
      const ytdBefore = buildYtdState({
        month,
        payslips: past.payslips.map(payslip => ({ month: payslip.month, ytd: payslip.ytd })),
        salaryRows: [],
        context: {
          startDate: employee.startDate,
          creditPointsOfMonth: of => entitledCreditPoints(workerMonth, of),
          leave: {
            rows: past.salaries.map(toLeaveRow),
            openings: [
              {
                as_of_month: employee.openingLeave.asOfMonth,
                vacation_days: employee.openingLeave.vacationDays,
                sickness_days: employee.openingLeave.sicknessDays,
              },
            ],
            workDaysPerWeekOf: () => 5,
          },
        },
      });
      const payslip = calculateWorkerMonth(workerMonth, ytdBefore);
      const pension = employee.funds.find(fund => fund.kind === 'PENSION');
      const trainingFund = employee.funds.find(fund => fund.kind === 'TRAINING_FUND');
      const salary = payslipToSalaryRecord(payslip, {
        ownerId,
        chargeId,
        nationalId: employee.nationalId,
        jobPercentage: employee.terms.jobPercentage,
        hours: null,
        hourlyRate: null,
        pensionRates: pension ? pension.rates : null,
        trainingFundRates: trainingFund
          ? { employee: trainingFund.rates.employee, employer: trainingFund.rates.employer }
          : null,
      });
      payslips.push(payslip);
      salaries.push(salary);
      past.payslips.push(payslip);
      past.salaries.push(salary);
    }

    const sum = (pick: (payslip: PayslipResult) => number) =>
      round2(payslips.reduce((total, payslip) => total + pick(payslip), 0));
    const label = `${m}/${PAYROLL_YEAR}`;
    const payments: DemoPayrollPayment[] = [
      ...payslips.map((payslip, index) => ({
        key: `${chargeKey}:net:${employees[index]!.key}`,
        businessId: payslip.workerId,
        amount: round2(payslip.netToPay),
        date: netsDate,
        description: text(
          `Salary ${label} ${EMPLOYEES[index]!.firstName.en.toUpperCase()} ${EMPLOYEES[index]!.lastName.en.toUpperCase()}`,
          `משכורת ${label} ${EMPLOYEES[index]!.firstName.he} ${EMPLOYEES[index]!.lastName.he}`,
        ),
      })),
      {
        key: `${chargeKey}:pension`,
        businessId: options.pensionFundId,
        amount: sum(p => p.pensionEmployee + p.pensionEmployer + p.severance),
        date: fundsDate,
        description: text(`ARBEL PENSION deposits ${label}`, `ארבל פנסיה הפקדות ${label}`),
      },
      {
        key: `${chargeKey}:training-fund`,
        businessId: options.trainingFundId,
        amount: sum(p => p.trainingFundEmployee + p.trainingFundEmployer),
        date: fundsDate,
        description: text(`ARBEL STUDY FUND deposits ${label}`, `ארבל השתלמות הפקדות ${label}`),
      },
      {
        key: `${chargeKey}:national-insurance`,
        businessId: options.socialSecurityBusinessId,
        amount: sum(
          p => p.nationalInsuranceEmployee + p.nationalInsuranceEmployer + p.healthInsurance,
        ),
        date: authoritiesDate,
        description: text(`National Insurance ${label}`, `ביטוח לאומי ${label}`),
      },
      {
        key: `${chargeKey}:income-tax`,
        businessId: options.taxDeductionsBusinessId,
        amount: sum(p => p.incomeTax),
        date: authoritiesDate,
        description: text(`Income tax deductions ${label}`, `מס הכנסה ניכויים ${label}`),
      },
    ].filter(payment => payment.amount > 0);

    months.push({
      month,
      monthNumber,
      chargeKey,
      chargeId,
      runId: demoId('payroll-run', month),
      rulesVersion: PAYROLL_RULES_VERSION,
      totals: {
        totals: { ...sumPayslips(payslips, form102Totals(month, payslips)) },
        skippedWorkers: [],
      },
      finalizedAt: `${isoDate(PAYROLL_YEAR, monthNumber + 1, 4)}T09:30:00Z`,
      payslips: payslips.map(payslip => ({
        id: demoId('payslip', `${month}:${payslip.workerId}`),
        employeeId: payslip.workerId,
        gross: payslip.gross,
        net: payslip.net,
        employerCost: payslip.employerCost,
        result: payslip,
      })),
      salaries,
      payments,
    });
  }

  return {
    employees,
    funds: [
      { id: options.pensionFundId, type: 'pension' },
      { id: options.trainingFundId, type: 'training_fund' },
    ],
    employer: {
      deductionFileNumber: inventedNumber('95190042'),
      nationalInsuranceFileNumber: inventedNumber('95190042'),
      contactFirstName: employees[0]!.firstName,
      contactLastName: employees[0]!.lastName,
      contactEmail: 'payroll@koralit.example',
      bankNumber: 99,
      branchNumber: 104,
      accountNumber: '208415',
    },
    months,
  };
}
