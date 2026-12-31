import { GraphQLError } from 'graphql';
import {
  accrueSickDays,
  auditPayslips,
  buildForm102,
  calculatePayslip,
  catchUpCreditPoints,
  creditPointsFromForm101,
  daysInMonth,
  dischargedSoldierPoints,
  employedDaysInMonth,
  emptyYtd,
  monthsBetween,
  PayrollInputError,
  PayrollRulesError,
  RULES_VERSION,
  type AuditEntry,
  type DegreeFact,
  type Employee,
  type AuditSeverity as EngineAuditSeverity,
  type BenefitInKind as EngineBenefit,
  type PayslipResult as EnginePayslip,
  type YtdState as EngineYtd,
  type Form101Facts,
  type Form102,
  type FundTerms,
  type PayItem,
  type PayItemFlags,
  type PayslipInput,
  type RecordedPayslip,
  type TaxCoordination,
} from '@accounter/israeli-payroll';
import { statutoryVacationAccrual } from '../../salaries/helpers/leave-balance.helper.js';
import { yearOf, type YearMonth } from './month.helper.js';

/**
 * The payroll module's mapping to and from the calculator `@accounter/israeli-payroll`.
 *
 * The module stores workers, terms, funds, tax profiles and month inputs in its own shapes (below).
 * This file turns them into the calculator's `PayslipInput`, and the calculator's result into the
 * payslip the module stores and serves. The calculator's full result stays on every payslip
 * (`engine`), so Forms 102, 106 and 126 and the run files are built from exactly what was
 * calculated.
 */

export const PAYROLL_RULES_VERSION = RULES_VERSION;

/** A pay component: a recurring allowance from the terms, or a one-off item of a month. */
export interface PayComponent {
  /** e.g. BONUS, DIFFERENCE, GIFT, RECOVERY, TRAVEL, PHONE, MEALS, OTHER, or a calculator code */
  code: string;
  label?: string | null;
  amount: number;
  /** pension contributions are calculated on it */
  pensionable: boolean;
  /** part of the taxable income */
  taxable: boolean;
}

/** A benefit in kind (car, phone, meals): not paid, but its value is taxable imputed income. */
export interface BenefitInKind {
  code: string;
  label?: string | null;
  value: number;
}

export interface TaxProfileChild {
  birthDate: string;
  inCustody: boolean;
  receivesChildAllowance: boolean;
  disabled: boolean;
}

export type AcademicDegreeKind = 'BACHELOR' | 'MASTER' | 'DOCTORATE' | 'PROFESSIONAL_CERTIFICATE';

export interface TaxProfileDegree {
  kind: AcademicDegreeKind;
  completedOn: string;
}

export interface TaxCoordinationCertificate {
  reference?: string | null;
  validFrom: string;
  validTo: string;
  /** a fixed withholding rate in this job, as a percentage */
  taxRate?: number | null;
  /** credit points to use in this job */
  creditPointsHere?: number | null;
  /** income in this job up to which the rate applies */
  ceilingAmount?: number | null;
  notes?: string | null;
}

export interface EngineFund {
  fundId: string | null;
  employeeRate: number;
  employerRate: number;
  severanceRate: number;
  disabilityRate: number;
  section14: boolean;
  section14Coverage: number | null;
  salaryCap: number | null;
}

export interface EngineTaxProfile {
  maritalStatus: string | null;
  spouseHasIncome: boolean | null;
  singleParent: boolean;
  /** the other parent died or is not registered */
  soleParent: boolean;
  /** share in the cost of children who live with the other parent, percent */
  childMaintenancePercent: number | null;
  /** days of reserve duty as a combat soldier in the year before the tax year */
  combatReserveDaysPreviousYear: number | null;
  children: TaxProfileChild[];
  disabled: boolean;
  newImmigrantSince: string | null;
  returningResidentSince: string | null;
  dischargedSoldierRelease: string | null;
  militaryServiceMonths: number | null;
  degrees: TaxProfileDegree[];
  eligibleTown: string | null;
  eligibleTownSince: string | null;
  /** alimony to a former spouse, not child support */
  paysAlimony: boolean;
  mainEmployer: boolean;
  hasOtherIncome: boolean;
  otherIncomeKind: string | null;
  coordinationCertificates: TaxCoordinationCertificate[];
  authorityCreditPoints: number | null;
}

/** Everything the calculator needs about one worker for one month. */
export interface EngineWorkerMonth {
  workerId: string;
  month: YearMonth;
  birthDate: string | null;
  gender: string | null;
  israelResident: boolean;
  controllingShareholder: boolean;
  startDate: string;
  endDate: string | null;
  terms: {
    payBasis: 'MONTHLY' | 'HOURLY' | 'DAILY' | 'PROJECT';
    baseSalary: number;
    jobPercentage: number;
    workDaysPerWeek: number;
    globalOvertimeAmount: number;
    globalOvertimePensionable: boolean;
    allowances: PayComponent[];
    benefits: BenefitInKind[];
  };
  pension: EngineFund | null;
  trainingFund: EngineFund | null;
  taxProfile: EngineTaxProfile | null;
  inputs: {
    workDays: number | null;
    workHours: number | null;
    vacationDays: number;
    sickDays: number;
    reserveDays: number;
    payItems: PayComponent[];
    benefitValues: BenefitInKind[];
    otherEmployerSalary: number | null;
    otherEmployerTax: number | null;
    reserveDutyPay: number | null;
  };
}

/**
 * The year-to-date state a payslip carries: the calculator's own state, which the next month
 * continues from exactly, plus what the module keeps across months itself.
 */
export interface YtdState extends EngineYtd {
  /** taxable value of benefits and deposit excesses so far this tax year */
  imputedIncome: number;
  /** vacation and sick-day balances after the month; null when unknown (no history) */
  vacationBalance: number | null;
  sickBalance: number | null;
  /**
   * The months of the tax year that the amounts count, oldest first: `payslips` of them. Payslips
   * stored before the list was kept lack it: see `countedMonthsOf`.
   */
  countedMonths: YearMonth[];
  /** where the state the calculation started from came from */
  source: 'EMPTY' | 'PAYSLIPS' | 'SALARY_RECORDS' | 'MIXED';
}

export interface PayslipLine {
  code: string;
  label: string;
  amount: number;
  quantity?: number | null;
  rate?: number | null;
}

/** The gross pay split the way `salaries` rows (and so the salary charge ledger) store it. */
export interface PayslipComponents {
  base: number;
  globalOvertime: number;
  bonus: number;
  gift: number;
  recovery: number;
  vacationPayout: number;
  travel: number;
  /** reserve-duty pay (Hebrew: תגמולי מילואים) */
  reserveDuty: number;
  /** every other paid component (differences, commissions, allowances) */
  other: number;
}

export interface PayslipResult {
  workerId: string;
  month: YearMonth;
  rulesVersion: string;
  earnings: PayslipLine[];
  /** benefits in kind and taxable deposit excesses: taxed, not paid */
  benefits: PayslipLine[];
  deductions: PayslipLine[];
  employerContributions: PayslipLine[];
  /** paid pay, reimbursements excluded; the components add up to `gross` */
  components: PayslipComponents;
  gross: number;
  /** printed taxable income (reserve-duty pay excluded) */
  taxableIncome: number;
  insurableIncome: number;
  /** gross less income tax, NI, health and the employee's pension and training fund */
  net: number;
  /** what is transferred: `net` less voluntary deductions plus reimbursements */
  netToPay: number;
  reimbursements: number;
  voluntaryDeductions: number;
  employerCost: number;
  incomeTax: number;
  nationalInsuranceEmployee: number;
  healthInsurance: number;
  nationalInsuranceEmployer: number;
  pensionEmployee: number;
  /** the employer's pension deposit, its disability insurance included */
  pensionEmployer: number;
  severance: number;
  trainingFundEmployee: number;
  trainingFundEmployer: number;
  imputedIncome: number;
  creditPoints: number;
  pensionFundId: string | null;
  trainingFundId: string | null;
  workDays: number | null;
  vacationAccrued: number | null;
  vacationUsed: number;
  vacationBalance: number | null;
  sickAccrued: number | null;
  sickUsed: number;
  sickBalance: number | null;
  warnings: string[];
  /**
   * Earlier months of the tax year that this payslip makes up for: see `lateMonthsOfYear`. Payslips
   * stored before the list was kept lack it, and make up for none.
   */
  lateMonths?: YearMonth[];
  /** the year-to-date state after this month */
  ytd: YtdState;
  /** the calculator's full result, for forms and files */
  engine: EnginePayslip;
}

export type AuditSeverity = 'ERROR' | 'WARNING' | 'INFO';

export interface AuditFinding {
  workerId: string;
  month: YearMonth;
  code: string;
  severity: AuditSeverity;
  message: string;
  expected?: number | null;
  actual?: number | null;
}

/** One month of a worker's stored history, as the audit re-checks it. */
export interface AuditHistoryEntry {
  /** the month as it was paid: the worker's facts, and the pay of the month */
  worker: EngineWorkerMonth;
  /** what the stored payslip or salary record says was deducted and deposited */
  recorded: RecordedPayslip;
  /**
   * The state before the month, or null to carry on from the worker's month before it as recorded.
   * The first month of a worker needs one, and so does a payslip that counts months the payslip
   * before it left out: what was recorded until then does not lead to its amounts.
   */
  ytdBefore: YtdState | null;
}

export interface Form102Totals {
  employeeCount: number;
  nationalInsuranceBase: number;
  nationalInsuranceEmployee: number;
  nationalInsuranceEmployer: number;
  healthInsurance: number;
  incomeTax: number;
  controllingShareholderCount: number;
  /** NI and health, employee and employer, as Form 102 computes them on the summed wages */
  totalContributions: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function emptyYtdState(taxYear: number): YtdState {
  return {
    ...emptyYtd(taxYear),
    imputedIncome: 0,
    vacationBalance: null,
    sickBalance: null,
    countedMonths: [],
    source: 'EMPTY',
  };
}

/** The calculator's part of a carried state. */
export function engineYtdOf(state: YtdState): EngineYtd {
  const {
    imputedIncome: _imputed,
    vacationBalance: _vacation,
    sickBalance: _sick,
    countedMonths: _months,
    source: _source,
    ...engine
  } = state;
  return engine;
}

// ---------------------------------------------------------------------------------------------
// pay items

/**
 * The module's codes (the ones the screens offer) to the calculator's. A code the calculator knows
 * is passed as is; any other code is paid, taxable and insurable.
 */
export const PAY_ITEM_CODE_MAP: Readonly<Record<string, string>> = {
  BASE: 'BASE_SALARY',
  BONUS: 'BONUS',
  DIFFERENCE: 'WAGE_DIFFERENCES',
  DIFFERENCES: 'WAGE_DIFFERENCES',
  GIFT: 'HOLIDAY_GIFT',
  RECOVERY: 'CONVALESCENCE',
  TRAVEL: 'TRAVEL',
  PHONE: 'PHONE_ALLOWANCE',
  MEALS: 'MEALS_ALLOWANCE',
  VACATION_PAYOUT: 'VACATION_REDEMPTION',
  RESERVE_DUTY: 'RESERVE_DUTY_PAY',
  OTHER: 'OTHER_TAXABLE',
};

/** Calculator codes by the `salaries` column the ledger books them in; the rest go to `other`. */
const COMPONENT_OF_CODE: Readonly<Record<string, keyof PayslipComponents>> = {
  BASE_SALARY: 'base',
  HOURLY_WAGE: 'base',
  DAILY_WAGE: 'base',
  ABSENCE_DEDUCTION: 'base',
  VACATION_PAY: 'base',
  SICK_PAY: 'base',
  HOLIDAY_PAY: 'base',
  FIXED_ALLOWANCE: 'base',
  SENIORITY_ALLOWANCE: 'base',
  GLOBAL_OVERTIME: 'globalOvertime',
  OVERTIME: 'globalOvertime',
  BONUS: 'bonus',
  MONTHLY_BONUS: 'bonus',
  THIRTEENTH_SALARY: 'bonus',
  HOLIDAY_GIFT: 'gift',
  CONVALESCENCE: 'recovery',
  VACATION_REDEMPTION: 'vacationPayout',
  TRAVEL: 'travel',
  RESERVE_DUTY_PAY: 'reserveDuty',
};

export const REIMBURSEMENT_CODE = 'REIMBURSEMENT';

export function payItemOf(component: PayComponent): PayItem {
  const code = PAY_ITEM_CODE_MAP[component.code] ?? component.code;
  const flags: Partial<PayItemFlags> = { pensionable: component.pensionable };
  if (!component.taxable) {
    flags.taxable = false;
    flags.insurable = false;
  }
  return {
    code,
    amount: component.amount,
    ...(component.label ? { label: component.label } : {}),
    flags,
  };
}

/** Splits the paid lines of a payslip into the `salaries` columns. */
export function componentsOf(earnings: readonly PayslipLine[]): PayslipComponents {
  const components: PayslipComponents = {
    base: 0,
    globalOvertime: 0,
    bonus: 0,
    gift: 0,
    recovery: 0,
    vacationPayout: 0,
    travel: 0,
    reserveDuty: 0,
    other: 0,
  };
  for (const line of earnings) {
    if (line.code === REIMBURSEMENT_CODE) {
      continue;
    }
    const key = COMPONENT_OF_CODE[line.code] ?? 'other';
    components[key] = round2(components[key] + line.amount);
  }
  return components;
}

// ---------------------------------------------------------------------------------------------
// people and tax facts

export function engineGender(gender: string | null | undefined): 'male' | 'female' | undefined {
  const value = gender?.trim().toLowerCase();
  if (!value) {
    return undefined;
  }
  if (['male', 'm', 'man', 'זכר'].includes(value)) {
    return 'male';
  }
  if (['female', 'f', 'woman', 'נקבה'].includes(value)) {
    return 'female';
  }
  return undefined;
}

const DEGREE_KIND: Record<AcademicDegreeKind, { kind: DegreeFact['kind']; studyYears?: number }> = {
  BACHELOR: { kind: 'bachelor' },
  MASTER: { kind: 'master' },
  // The calculator models the doctorate in medicine only; other doctorates get the second-degree
  // half point, the closest of its kinds.
  DOCTORATE: { kind: 'master' },
  // a professional certificate: one point for one year, as a one-year first degree
  PROFESSIONAL_CERTIFICATE: { kind: 'bachelor', studyYears: 1 },
};

/** A degree or certificate of the tax profile, as the calculator takes it. */
export function degreeFactOf(degree: TaxProfileDegree): DegreeFact {
  return { ...DEGREE_KIND[degree.kind], completedYear: Number(degree.completedOn.slice(0, 4)) };
}

/**
 * Whether alimony gives a credit point (section 40א): only to a divorced employee who has married
 * someone else, so an employee who pays a former spouse and is married now.
 */
export function alimonyGivesPoint(
  profile: Pick<EngineTaxProfile, 'paysAlimony' | 'maritalStatus'>,
): boolean {
  return profile.paysAlimony && profile.maritalStatus === 'MARRIED';
}

/** Form 101 facts of a tax profile, for the credit points. */
export function form101FactsOf(params: {
  gender: 'male' | 'female';
  israelResident: boolean;
  taxProfile: EngineTaxProfile | null;
}): Form101Facts {
  const { taxProfile: profile } = params;
  const facts: Form101Facts = { gender: params.gender, resident: params.israelResident };
  if (!profile) {
    return facts;
  }
  if (profile.children.length) {
    facts.children = profile.children.map(child => ({
      birthDate: child.birthDate,
      livesWithEmployee: child.inCustody,
      disabled: child.disabled,
    }));
  }
  if (profile.singleParent) {
    facts.singleParent = true;
  }
  if (profile.soleParent) {
    facts.soleParent = true;
  }
  if (profile.childMaintenancePercent) {
    facts.childMaintenanceShare = profile.childMaintenancePercent / 100;
  }
  if (profile.combatReserveDaysPreviousYear) {
    facts.combatReserveDaysPreviousYear = profile.combatReserveDaysPreviousYear;
  }
  if (alimonyGivesPoint(profile)) {
    facts.paysAlimonyRemarried = true;
  }
  if (profile.degrees.length) {
    facts.degrees = profile.degrees.map(degreeFactOf);
  }
  if (profile.dischargedSoldierRelease) {
    facts.dischargedSoldier = {
      dischargeDate: profile.dischargedSoldierRelease,
      serviceMonths: profile.militaryServiceMonths ?? 0,
    };
  }
  if (profile.newImmigrantSince) {
    facts.newImmigrant = { arrivalDate: profile.newImmigrantSince };
  }
  return facts;
}

function lastDayOf(month: YearMonth) {
  return `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
}

/** The coordination certificate in force in a month, if any. */
export function certificateInMonth(
  profile: EngineTaxProfile | null,
  month: YearMonth,
): TaxCoordinationCertificate | null {
  const start = `${month}-01`;
  const end = lastDayOf(month);
  return (
    profile?.coordinationCertificates.find(
      certificate => certificate.validFrom <= end && certificate.validTo >= start,
    ) ?? null
  );
}

/**
 * The credit points a worker is entitled to in a month, as `buildPayslipInput` gives them to the
 * calculator. Used to fill in months the calculator did not run (history from salary records).
 */
export function entitledCreditPoints(
  worker: Pick<EngineWorkerMonth, 'gender' | 'israelResident' | 'taxProfile'>,
  month: YearMonth,
): number {
  const certificate = certificateInMonth(worker.taxProfile, month);
  if (certificate?.creditPointsHere != null) {
    return certificate.creditPointsHere;
  }
  if (worker.taxProfile?.authorityCreditPoints != null) {
    return worker.taxProfile.authorityCreditPoints;
  }
  if (worker.taxProfile && !worker.taxProfile.mainEmployer) {
    return 0;
  }
  const facts = form101FactsOf({
    gender: engineGender(worker.gender) ?? 'male',
    israelResident: worker.israelResident,
    taxProfile: worker.taxProfile,
  });
  return creditPointsFromForm101(facts, month, { allowFallbackToLatestYear: true }).total;
}

// ---------------------------------------------------------------------------------------------
// input

function fundTermsOf(fund: EngineFund | null): FundTerms | null {
  if (!fund) {
    return null;
  }
  return {
    ...(fund.fundId ? { fundId: fund.fundId } : {}),
    employeePct: fund.employeeRate,
    employerPct: fund.employerRate,
    severancePct: fund.severanceRate,
    disabilityPct: fund.disabilityRate,
    wageCap: fund.salaryCap,
    section14: fund.section14,
  };
}

function engineEmployee(worker: EngineWorkerMonth): Employee {
  const gender = engineGender(worker.gender);
  const basis = worker.terms.payBasis;
  return {
    id: worker.workerId,
    ...(gender ? { gender } : {}),
    ...(worker.birthDate ? { birthDate: worker.birthDate } : {}),
    startDate: worker.startDate,
    endDate: worker.endDate,
    controllingShareholder: worker.controllingShareholder,
    jobPercentage: worker.terms.jobPercentage,
    payBasis: basis === 'HOURLY' ? 'hourly' : basis === 'DAILY' ? 'daily' : 'monthly',
    ...(basis === 'HOURLY' || basis === 'DAILY' ? { rate: worker.terms.baseSalary } : {}),
    workDaysPerWeek: worker.terms.workDaysPerWeek >= 6 ? 6 : 5,
  };
}

export interface EngineInput {
  input: PayslipInput;
  /** what the mapping assumed or left out, for the payslip's warnings */
  warnings: string[];
}

/** The calculator's input for one worker and month, from stored facts and the state before it. */
export function buildPayslipInput(worker: EngineWorkerMonth, ytdBefore: YtdState): EngineInput {
  const { month, terms, inputs, taxProfile } = worker;
  const warnings: string[] = [];
  const payItems: PayItem[] = [];

  // A monthly salary (and global overtime) is prorated by calendar days in the month of joining or
  // leaving; hourly and daily pay come from the hours or days entered.
  const employedDays = employedDaysInMonth(month, worker.startDate, worker.endDate);
  const share = employedDays / daysInMonth(month);
  const prorate = (amount: number) => (share < 1 ? round2(amount * share) : amount);
  switch (terms.payBasis) {
    case 'HOURLY': {
      if (inputs.workHours == null) {
        warnings.push('No work hours were entered for an hourly worker: no hourly pay');
      }
      const hours = inputs.workHours ?? 0;
      payItems.push({
        code: 'HOURLY_WAGE',
        amount: round2(hours * terms.baseSalary),
        quantity: hours,
        rate: terms.baseSalary,
      });
      break;
    }
    case 'DAILY': {
      if (inputs.workDays == null) {
        warnings.push('No work days were entered for a daily worker: no daily pay');
      }
      const days = inputs.workDays ?? 0;
      payItems.push({
        code: 'DAILY_WAGE',
        amount: round2(days * terms.baseSalary),
        quantity: days,
        rate: terms.baseSalary,
      });
      break;
    }
    default: {
      if (share > 0 && share < 1) {
        warnings.push(
          `Employed ${employedDays} of ${daysInMonth(month)} days: the monthly salary and global overtime are prorated by calendar days`,
        );
      }
      payItems.push({ code: 'BASE_SALARY', amount: prorate(terms.baseSalary) });
    }
  }
  if (terms.globalOvertimeAmount) {
    payItems.push({
      code: 'GLOBAL_OVERTIME',
      amount: prorate(terms.globalOvertimeAmount),
      flags: { pensionable: terms.globalOvertimePensionable },
    });
  }
  for (const component of [...terms.allowances, ...inputs.payItems]) {
    if (component.amount) {
      payItems.push(payItemOf(component));
    }
  }
  if (inputs.reserveDutyPay) {
    payItems.push({ code: 'RESERVE_DUTY_PAY', amount: inputs.reserveDutyPay });
  }

  const benefits: EngineBenefit[] = [...terms.benefits, ...inputs.benefitValues]
    .filter(benefit => benefit.value)
    .map(benefit => ({
      code: benefit.code,
      value: benefit.value,
      ...(benefit.label ? { label: benefit.label } : {}),
    }));

  // income tax: a certificate's fixed rate, the maximum rate in a secondary job without one, or
  // the cumulative method with the other employer's salary joined (tax coordination)
  const gender = engineGender(worker.gender);
  const certificate = certificateInMonth(taxProfile, month);
  const secondaryJob = taxProfile != null && !taxProfile.mainEmployer;
  let creditPoints: number | undefined;
  let form101: Form101Facts | undefined;
  let taxCoordination: TaxCoordination | undefined;
  if (certificate?.taxRate != null) {
    taxCoordination = { kind: 'fixedRate', ratePct: certificate.taxRate };
    if (certificate.ceilingAmount != null) {
      warnings.push(
        `The coordination certificate's ceiling (${certificate.ceilingAmount}) is not applied: its rate is used on the whole salary`,
      );
    }
  } else if (secondaryJob) {
    taxCoordination = { kind: 'maximumRate' };
    warnings.push(
      'A secondary job without a coordination certificate: income tax at the maximum rate',
    );
  } else if (inputs.otherEmployerSalary) {
    taxCoordination = {
      kind: 'combined',
      otherEmployerTaxableIncome: inputs.otherEmployerSalary,
      otherEmployerTaxWithheld: inputs.otherEmployerTax ?? 0,
    };
  }
  if (certificate?.creditPointsHere != null) {
    creditPoints = certificate.creditPointsHere;
  } else if (taxProfile?.authorityCreditPoints != null) {
    creditPoints = taxProfile.authorityCreditPoints;
  } else if (!secondaryJob) {
    if (!gender) {
      warnings.push('The worker has no gender on file: credit points assume a man');
    }
    form101 = form101FactsOf({
      gender: gender ?? 'male',
      israelResident: worker.israelResident,
      taxProfile,
    });
    if (taxProfile?.paysAlimony && !alimonyGivesPoint(taxProfile)) {
      warnings.push(
        'Alimony gives no credit point here: the law gives it only to an employee who has remarried, and the marital status is not married',
      );
    }
    if (form101.dischargedSoldier && taxProfile?.militaryServiceMonths == null) {
      // what a full service would give, also for the earlier months that this payslip makes up for
      const fullService = {
        ...form101,
        dischargedSoldier: { ...form101.dischargedSoldier, serviceMonths: 24 },
      };
      const { entitledToDate } = catchUpCreditPoints({
        month,
        startDate: worker.startDate,
        entitlement: m => dischargedSoldierPoints(fullService, m),
        appliedBefore: 0,
      });
      if (entitledToDate > 0) {
        warnings.push(
          'Discharged-soldier credit points are not given: enter the months of service in the tax profile',
        );
      }
    }
  }
  if (taxProfile?.eligibleTown) {
    warnings.push(
      `The eligible-town credit (${taxProfile.eligibleTown}) is not applied: its rate and ceiling are not on file`,
    );
  }
  if (taxProfile?.returningResidentSince && !taxProfile.newImmigrantSince) {
    warnings.push(
      'Returning-resident credit points are not calculated: enter them as the credit points the Tax Authority granted',
    );
  }
  if (taxProfile?.disabled) {
    warnings.push('The section 9(5) exemption of a disabled worker is not applied');
  }

  const input: PayslipInput = {
    employee: engineEmployee(worker),
    month,
    payItems,
    ...(benefits.length ? { benefits } : {}),
    ...(creditPoints === undefined ? {} : { creditPoints }),
    ...(form101 ? { form101 } : {}),
    funds: { pension: fundTermsOf(worker.pension), trainingFund: fundTermsOf(worker.trainingFund) },
    ...(taxCoordination ? { taxCoordination } : {}),
    // in a secondary job the main employer applies the reduced Bituach Leumi band
    ...(secondaryJob ? { bituachLeumi: { noReducedBand: true } } : {}),
    ytd: engineYtdOf(ytdBefore),
    options: {
      globalOvertimePensionable: terms.globalOvertimePensionable,
      rules: { allowFallbackToLatestYear: true },
    },
  };
  return { input, warnings };
}

// ---------------------------------------------------------------------------------------------
// result

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/** Maps the calculator's result to the payslip the module stores. */
export function mapPayslipResult(params: {
  worker: EngineWorkerMonth;
  engine: EnginePayslip;
  ytdBefore: YtdState;
  warnings?: string[];
}): PayslipResult {
  const { worker, engine, ytdBefore } = params;
  const { month, inputs } = worker;
  const employed = employedDaysInMonth(month, worker.startDate, worker.endDate) > 0;
  const imputedIncome = round2(
    engine.imputed.benefits +
      engine.imputed.trainingFund +
      engine.imputed.employerPension +
      engine.imputed.severance,
  );

  // Vacation and sick days: a balance is carried once known. A worker hired this month with no
  // history starts from zero; one employed before with no known balance stays unknown until an
  // opening balance is entered (employee_leave_balances), rather than starting from a guess.
  const noHistory =
    ytdBefore.source === 'EMPTY' &&
    ytdBefore.lastMonth === null &&
    worker.startDate.slice(0, 7) >= month;
  const jobShare = worker.terms.jobPercentage / 100;
  // the start month earns only its employed part, as the leave walk reads it back
  const vacationAccrued = employed
    ? statutoryVacationAccrual({
        startDate: worker.startDate,
        month,
        workDaysPerWeek: worker.terms.workDaysPerWeek,
        jobShare,
        hourly: worker.terms.payBasis === 'HOURLY',
      })
    : 0;
  const previousVacation = ytdBefore.vacationBalance ?? (noHistory ? 0 : null);
  const vacationBalance =
    previousVacation === null
      ? null
      : round4(previousVacation + vacationAccrued - inputs.vacationDays);
  const sickAccrued = employed ? round4(1.5 * jobShare) : 0;
  const previousSick = ytdBefore.sickBalance ?? (noHistory ? 0 : null);
  const sickBalance =
    previousSick === null
      ? null
      : accrueSickDays({
          balance: previousSick,
          monthsWorked: employed ? jobShare : 0,
          used: inputs.sickDays,
        });

  const lines = (
    list: readonly {
      code: string;
      label: string;
      amount: number;
      quantity?: number;
      rate?: number;
    }[],
  ) => list.map(line => ({ ...line, quantity: line.quantity ?? null, rate: line.rate ?? null }));

  const warnings = [...(params.warnings ?? []), ...engine.warnings.map(warning => warning.message)];
  if (engine.reimbursements) {
    warnings.push(
      `Net to pay ${engine.netToPay} includes expense refunds of ${engine.reimbursements}. The salary records hold the net salary: link the refunded expenses on the salary charge`,
    );
  }

  const sameTaxYear = ytdBefore.taxYear === engine.ytd.taxYear;
  return {
    workerId: worker.workerId,
    month,
    rulesVersion: engine.rulesVersion,
    earnings: lines(engine.earnings),
    benefits: lines(engine.benefits),
    deductions: lines(engine.deductions),
    employerContributions: lines(engine.employerContributions),
    components: componentsOf(engine.earnings),
    gross: engine.gross,
    taxableIncome: engine.taxableIncome,
    insurableIncome: engine.insurableIncome,
    net: engine.netSalary,
    netToPay: engine.netToPay,
    reimbursements: engine.reimbursements,
    voluntaryDeductions: engine.voluntaryDeductions,
    employerCost: engine.employerCost,
    incomeTax: engine.incomeTax.amount,
    nationalInsuranceEmployee: engine.bituachLeumi.nationalInsurance,
    healthInsurance: engine.bituachLeumi.health,
    nationalInsuranceEmployer: engine.bituachLeumi.employer,
    pensionEmployee: engine.pension.employee,
    pensionEmployer: round2(engine.pension.employer + engine.pension.disability),
    severance: engine.pension.severance,
    trainingFundEmployee: engine.trainingFund.employee,
    trainingFundEmployer: engine.trainingFund.employer,
    imputedIncome,
    creditPoints: engine.creditPoints.points,
    pensionFundId: worker.pension?.fundId ?? null,
    trainingFundId: worker.trainingFund?.fundId ?? null,
    workDays: inputs.workDays,
    vacationAccrued,
    vacationUsed: inputs.vacationDays,
    vacationBalance,
    sickAccrued,
    sickUsed: inputs.sickDays,
    sickBalance,
    warnings,
    ytd: {
      ...engine.ytd,
      imputedIncome: round2((sameTaxYear ? ytdBefore.imputedIncome : 0) + imputedIncome),
      vacationBalance,
      sickBalance,
      countedMonths: [...(sameTaxYear ? ytdBefore.countedMonths : []), month],
      source: ytdBefore.source,
    },
    engine,
  };
}

function translateEngineError(error: unknown, workerId: string, month: string): never {
  if (error instanceof PayrollInputError) {
    throw new GraphQLError(
      `The payroll input of worker ${workerId} for ${month} is invalid: ${error.issues.join('; ')}`,
      { extensions: { code: 'PAYROLL_INPUT_INVALID' } },
    );
  }
  if (error instanceof PayrollRulesError) {
    throw new GraphQLError(`No payroll rules for ${month}: ${error.message}`, {
      extensions: { code: 'PAYROLL_RULES_MISSING' },
    });
  }
  throw error;
}

/** Calculates one worker's month from the state before it. */
export function calculateWorkerMonth(
  worker: EngineWorkerMonth,
  ytdBefore: YtdState,
): PayslipResult {
  const { input, warnings } = buildPayslipInput(worker, ytdBefore);
  let engine: EnginePayslip;
  try {
    engine = calculatePayslip(input);
  } catch (error) {
    translateEngineError(error, worker.workerId, worker.month);
  }
  return mapPayslipResult({ worker, engine, ytdBefore, warnings });
}

// ---------------------------------------------------------------------------------------------
// Form 102

/** Form 102 of a month, from its payslips, as the calculator builds it. */
export function form102Of(month: YearMonth, payslips: readonly PayslipResult[]): Form102 {
  return buildForm102(
    month,
    payslips.map(payslip => payslip.engine),
    { allowFallbackToLatestYear: true },
  );
}

export function form102Totals(
  month: YearMonth,
  payslips: readonly PayslipResult[],
): Form102Totals | null {
  if (!payslips.length) {
    return null;
  }
  const form = form102Of(month, payslips);
  const { regular, controllingShareholders, other } = form.bituachLeumi;
  const sum = (pick: (payslip: PayslipResult) => number) =>
    round2(payslips.reduce((total, payslip) => total + pick(payslip), 0));
  return {
    employeeCount: form.incomeTax.employeeCount,
    controllingShareholderCount: controllingShareholders.employeeCount,
    // both reports: the regular one and the one of additional payments (code 03)
    nationalInsuranceBase: round2(
      regular.totalWages +
        controllingShareholders.totalWages +
        other.totalWages +
        form.additionalPayments.regular.totalWages +
        form.additionalPayments.controllingShareholders.totalWages +
        form.additionalPayments.other.totalWages,
    ),
    nationalInsuranceEmployee: sum(payslip => payslip.nationalInsuranceEmployee),
    nationalInsuranceEmployer: sum(payslip => payslip.nationalInsuranceEmployer),
    healthInsurance: sum(payslip => payslip.healthInsurance),
    incomeTax: form.incomeTax.taxWithheld,
    totalContributions: form.bituachLeumi.totalContributions,
  };
}

// ---------------------------------------------------------------------------------------------
// audit

const SEVERITY: Record<EngineAuditSeverity, AuditSeverity> = {
  error: 'ERROR',
  warning: 'WARNING',
  info: 'INFO',
};

/** The figures of a stored payslip, as the audit compares them with a recalculation. */
export function recordedPayslipOf(payslip: PayslipResult): RecordedPayslip {
  return {
    taxableIncome: payslip.taxableIncome,
    insurableIncome: payslip.insurableIncome,
    incomeTax: payslip.incomeTax,
    nationalInsurance: payslip.nationalInsuranceEmployee,
    health: payslip.healthInsurance,
    employerNationalInsurance: payslip.nationalInsuranceEmployer,
    pensionEmployee: payslip.pensionEmployee,
    pensionEmployer: payslip.engine.pension.employer,
    severance: payslip.severance,
    trainingFundEmployee: payslip.trainingFundEmployee,
    trainingFundEmployer: payslip.trainingFundEmployer,
    trainingFundBenefit: payslip.engine.imputed.trainingFund,
    creditPoints: payslip.creditPoints,
    netToPay: payslip.netToPay,
  };
}

/**
 * Re-checks stored payslips against the rules. Each month is recalculated from the worker's facts
 * as they are now, so a fact corrected after the payslip was finalized shows as a difference.
 */
export function auditHistory(history: readonly AuditHistoryEntry[]): AuditFinding[] {
  // The calculator's audit starts from the state of its first month and then carries the recorded
  // history itself, so each month with a state of its own starts another audit of the worker.
  const audits = new Map<string, AuditEntry[][]>();
  const inOrder = history.toSorted((a, b) => a.worker.month.localeCompare(b.worker.month));
  for (const { worker, recorded, ytdBefore } of inOrder) {
    const ofWorker = audits.get(worker.workerId) ?? [];
    audits.set(worker.workerId, ofWorker);
    if (ytdBefore || !ofWorker.length) {
      ofWorker.push([]);
    }
    const { input } = buildPayslipInput(worker, ytdBefore ?? emptyYtdState(yearOf(worker.month)));
    ofWorker.at(-1)!.push({ input, recorded });
  }
  return [...audits.values()]
    .flat()
    .flatMap(entries => auditPayslips(entries))
    .map(issue => ({
      workerId: issue.employeeId,
      month: issue.month as YearMonth,
      code: issue.code,
      severity: SEVERITY[issue.severity],
      message: issue.message,
      expected: issue.expected ?? null,
      actual: issue.actual ?? null,
    }));
}

/** Keeps the Bituach Leumi months a payment in `month` may still be spread over (the 11 before). */
export function trimBlMonths(
  records: EngineYtd['blRecentMonths'],
  month: YearMonth,
): EngineYtd['blRecentMonths'] {
  return records
    .filter(record => {
      const distance = monthsBetween(record.month, month);
      return distance >= 1 && distance <= 11;
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}
