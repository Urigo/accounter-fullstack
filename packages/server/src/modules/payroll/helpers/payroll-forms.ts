import { randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';
import {
  BENEFIT_CATALOG,
  buildForm106,
  buildForm126,
  creditPointsFromForm101,
  getRules,
  marginalRate,
  monthsCountedInTaxYear,
  scaleBrackets,
  type CreditPointsLine,
  type Employee,
  type PayslipResult as EnginePayslip,
} from '@accounter/israeli-payroll';
import {
  encodeReportFile,
  generateBituachLeumiMonthlyFile,
  generateForm126File,
  generatePensionDepositFile,
  PayrollFormValidationError,
  pensionDepositFileName,
  renderForm101,
  renderForm102Reports,
  renderForm106,
  renderForm126Summary,
  renderPayslip,
  type Address,
  type BituachLeumiMonthlyData,
  type EmployerDetails,
  type Form101ChildCounts,
  type Form101Data,
  type Form101IncomeType,
  type Form102Data,
  type Form102NationalInsuranceColumn,
  type Form106Data,
  type Form126Data,
  type Form126Employee,
  type Form126Month,
  type MaritalStatus,
  type PayslipBalance,
  type PayslipData,
  type PayslipFundDeduction,
  type PensionDeposit,
  type PensionDepositComponent,
  type PensionDepositEmployee,
  type PensionDepositFileData,
} from '@accounter/israeli-payroll-forms';
import {
  generateMasavCreditFile,
  MasavValidationError,
  type MasavCreditFileInput,
  type MasavPayment,
} from '@accounter/masav-generator';
import { instantToLocalDateTime } from '../../../shared/helpers/index.js';
import type { PayrollModule } from '../types.js';
import type { RecordedFormMonth } from './form106-salary-records.helper.js';
import { monthNumberOf, monthOfDate, nextMonth, yearOf, type YearMonth } from './month.helper.js';
import type { PayrollFormKind } from './payroll-access.helper.js';
import {
  alimonyGivesPoint,
  certificateInMonth,
  engineGender,
  form101FactsOf,
  form102Of,
  REIMBURSEMENT_CODE,
  type EngineTaxProfile,
  type PayslipResult,
} from './payroll-engine.js';

/**
 * The payroll module's mapping to the forms and files of `@accounter/israeli-payroll-forms` and
 * `@accounter/masav-generator`: payslip and Form 101, 102, 106 and 126 PDFs, the Form 126 file,
 * the uniform pension file, the Bituach Leumi monthly sheet and the MASAV salary transfer file.
 */

/** The employer's payroll registrations (`payroll_employer_settings`). */
export interface PayrollEmployerSettings {
  /** income-tax deduction file (Hebrew: תיק ניכויים), 9 digits starting with 9 */
  deductionFileNumber: string | null;
  /** Bituach Leumi employer file, when it differs from the deduction file */
  nationalInsuranceFileNumber: string | null;
  masavInstitutionCode: string | null;
  masavSenderCode: string | null;
  contact: {
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    mobile: string | null;
    email: string | null;
  };
  bank: { bankNumber: number | null; branchNumber: number | null; accountNumber: string | null };
}

export interface PayrollEmployer {
  id: string;
  name: string;
  /** company number (Hebrew: ח.פ.) */
  companyId: string | null;
  address: string | null;
  city: string | null;
  zipCode: string | null;
  phone: string | null;
  email: string | null;
  settings: PayrollEmployerSettings | null;
}

export interface FormWorker {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string;
  nationalId: string | null;
  birthDate: string | null;
  gender: string | null;
  maritalStatus: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  startDate: string;
  endDate: string | null;
  israelResident: boolean | null;
  controllingShareholder: boolean;
  kibbutzMember: boolean | null;
  healthFund: string | null;
  jobPercentage: number | null;
  pensionPolicyNumber: string | null;
  trainingFundPolicyNumber: string | null;
  bankAccount: {
    bankNumber: number | null;
    branchNumber: number | null;
    accountNumber: number | string | null;
  };
}

/** A pension fund or training fund (`pension_funds`). */
export interface PayrollFund {
  id: string;
  name: string;
  /** the fund's code at the Capital Market Authority (Hebrew: קוד אוצר) */
  otsarId: string | null;
  managingCompanyId: string | null;
  type: string | null;
}

export interface RenderedFile {
  fileName: string;
  mimeType: string;
  content: Uint8Array;
}

const PDF = 'application/pdf';
const round2 = (value: number) => Math.round(value * 100) / 100;
const digitsOnly = (value: string | null | undefined) => (value ?? '').replace(/\D/g, '');

/** An Israeli phone number as local digits (`+972 52-...` → `052...`). */
export function phoneDigits(value: string | null | undefined): string | null {
  let digits = digitsOnly(value);
  if (digits.startsWith('972')) {
    digits = `0${digits.slice(3)}`;
  }
  return digits || null;
}

function invalid(message: string, issues: string[] = []): GraphQLError {
  return new GraphQLError(issues.length ? `${message}: ${issues.join('; ')}` : message, {
    extensions: { code: 'PAYROLL_FORM_INVALID', issues },
  });
}

/** Runs a form or file builder, turning its validation errors into a GraphQL error. */
export async function withFormErrors<T>(what: string, build: () => T | Promise<T>): Promise<T> {
  try {
    return await build();
  } catch (error) {
    if (error instanceof PayrollFormValidationError) {
      throw invalid(
        `${what} cannot be produced`,
        error.issues.map(issue => `${issue.path}: ${issue.message}`),
      );
    }
    if (error instanceof MasavValidationError) {
      throw invalid(
        `${what} cannot be produced`,
        error.issues.map(issue => `${issue.path}: ${issue.message}`),
      );
    }
    throw error;
  }
}

function settingsMissing(what: string): GraphQLError {
  return new GraphQLError(
    `${what} needs the employer's deduction file number: set it in the payroll employer settings`,
    { extensions: { code: 'PAYROLL_EMPLOYER_SETTINGS_MISSING' } },
  );
}

function employerAddress(employer: PayrollEmployer): Address | undefined {
  const zip = digitsOnly(employer.zipCode);
  const address: Address = {
    ...(employer.address ? { street: employer.address } : {}),
    ...(employer.city ? { city: employer.city } : {}),
    ...(zip.length >= 5 && zip.length <= 7 ? { zipCode: zip } : {}),
  };
  return Object.keys(address).length ? address : undefined;
}

/** The employer as the forms show it; fails without a deduction file number. */
export function employerDetails(employer: PayrollEmployer, what: string): EmployerDetails {
  const deductionFileNumber = employer.settings?.deductionFileNumber;
  if (!deductionFileNumber) {
    throw settingsMissing(what);
  }
  const address = employerAddress(employer);
  const companyId = digitsOnly(employer.companyId);
  const phone = phoneDigits(employer.phone);
  return {
    name: employer.name,
    deductionFileNumber,
    ...(companyId ? { companyId } : {}),
    ...(address ? { address } : {}),
    ...(phone ? { phone } : {}),
    ...(employer.email ? { email: employer.email } : {}),
  };
}

/**
 * The employer's file at Bituach Leumi as its reports take it, 11 digits: the 9 digits of the file
 * (the deduction file, unless the settings name another) and 00, for an employer without sub-files.
 */
function nationalInsuranceFile(employer: PayrollEmployer, deductionFileNumber: string): string {
  const file = employer.settings?.nationalInsuranceFileNumber ?? deductionFileNumber;
  return file.length === 9 ? `${file}00` : file;
}

function workerAddress(worker: FormWorker): Address | undefined {
  return worker.address ? { street: worker.address } : undefined;
}

export function splitName(worker: FormWorker): { firstName: string; lastName: string } {
  if (worker.firstName || worker.lastName) {
    return { firstName: worker.firstName ?? '', lastName: worker.lastName ?? '' };
  }
  const [first = '', ...rest] = worker.name.trim().split(/\s+/);
  return { firstName: first, lastName: rest.join(' ') };
}

const MARITAL: Record<string, MaritalStatus> = {
  single: 'single',
  married: 'married',
  divorced: 'divorced',
  widowed: 'widowed',
  widow: 'widowed',
  widower: 'widowed',
  separated: 'separated',
  רווק: 'single',
  רווקה: 'single',
  נשוי: 'married',
  נשואה: 'married',
  גרוש: 'divorced',
  גרושה: 'divorced',
  אלמן: 'widowed',
  אלמנה: 'widowed',
  פרוד: 'separated',
  פרודה: 'separated',
};

export function maritalStatusOf(value: string | null | undefined): MaritalStatus | undefined {
  const key = value?.trim().toLowerCase();
  return key ? MARITAL[key] : undefined;
}

const HEALTH_FUNDS: Record<string, PayrollModule.HealthFund> = {
  clalit: 'CLALIT',
  כללית: 'CLALIT',
  maccabi: 'MACCABI',
  מכבי: 'MACCABI',
  meuhedet: 'MEUHEDET',
  מאוחדת: 'MEUHEDET',
  leumit: 'LEUMIT',
  לאומית: 'LEUMIT',
  none: 'NONE',
};

/** The health fund in a worker's record, which was free text before it became a list. */
export function healthFundOf(
  value: string | null | undefined,
): PayrollModule.HealthFund | undefined {
  const key = value?.trim().toLowerCase();
  return key ? HEALTH_FUNDS[key] : undefined;
}

const HEALTH_FUND_NAMES = {
  CLALIT: 'כללית',
  MACCABI: 'מכבי',
  MEUHEDET: 'מאוחדת',
  LEUMIT: 'לאומית',
};

/** What Form 101 says about the health fund. Undefined when it is not known. */
function formHealthFund(worker: FormWorker): Form101Data['employee']['healthFund'] {
  const stored = worker.healthFund?.trim();
  if (!stored) {
    return undefined;
  }
  const fund = healthFundOf(stored);
  if (fund === 'NONE') {
    return { member: false };
  }
  return { member: true, name: fund ? HEALTH_FUND_NAMES[fund] : stored };
}

const formGender = (worker: FormWorker) => engineGender(worker.gender);

// ---------------------------------------------------------------------------------------------
// payslip

function payBasisOf(payslip: PayslipResult): PayslipData['employee']['payBasis'] {
  if (payslip.earnings.some(line => line.code === 'HOURLY_WAGE')) {
    return 'hourly';
  }
  if (payslip.earnings.some(line => line.code === 'DAILY_WAGE')) {
    return 'daily';
  }
  return 'monthly';
}

function seniorityYears(startDate: string, month: YearMonth): number {
  const [year, monthNumber] = startDate.split('-').map(Number);
  const months = (yearOf(month) - year) * 12 + (monthNumberOf(month) - monthNumber);
  return Math.max(0, Math.floor(months / 12));
}

const MANDATORY_DEDUCTIONS = new Set([
  'INCOME_TAX',
  'NATIONAL_INSURANCE',
  'HEALTH_INSURANCE',
  'PENSION_EMPLOYEE',
  'TRAINING_FUND_EMPLOYEE',
]);

/** `lateMonthsWarning` in Hebrew, the language of the printed payslip. */
function lateMonthsNote(months: readonly YearMonth[]): string {
  const printed = months.map(month => month.split('-').reverse().join('/')).join(', ');
  return `תלוש השכר הזה כולל השלמה עבור שכר ${printed}, שלא נכלל בחישוב תלוש השכר הסופי של חודש מאוחר יותר. מס ההכנסה וההטבות החייבות במס בו יכולים להיות שונים מבחודש רגיל.`;
}

/** The data of a payslip PDF. Its net is what is transferred: reimbursements in, voluntary out. */
export function payslipFormData(params: {
  employer: PayrollEmployer;
  worker: FormWorker;
  payslip: PayslipResult;
  funds?: readonly PayrollFund[];
  paymentDate?: string;
}): PayslipData {
  const { worker, payslip } = params;
  const engine = payslip.engine;
  const fundName = (id: string | null) =>
    params.funds?.find(fund => fund.id === id)?.name ?? undefined;
  const notes: string[] = [];

  const payments: PayslipData['payments'] = payslip.earnings
    .filter(line => line.code !== REIMBURSEMENT_CODE)
    .map(line => ({
      code: line.code,
      description: line.label,
      amount: line.amount,
      ...(line.quantity == null ? {} : { quantity: line.quantity }),
      ...(line.rate == null ? {} : { rate: line.rate }),
    }));
  for (const benefit of payslip.benefits) {
    notes.push(`${benefit.label}: ${benefit.amount} added to the taxable income (not paid)`);
  }

  const funds: PayslipFundDeduction[] = [];
  if (payslip.pensionFundId || engine.pension.employee) {
    funds.push({
      description: 'Pension (employee)',
      ...(fundName(payslip.pensionFundId) ? { fundName: fundName(payslip.pensionFundId) } : {}),
      basis: engine.pension.wage,
      amount: payslip.pensionEmployee,
    });
  }
  if (payslip.trainingFundId || engine.trainingFund.employee) {
    funds.push({
      description: 'Training fund (employee)',
      ...(fundName(payslip.trainingFundId) ? { fundName: fundName(payslip.trainingFundId) } : {}),
      basis: engine.trainingFund.wage,
      amount: payslip.trainingFundEmployee,
    });
  }
  const other: { description: string; amount: number }[] = payslip.deductions
    .filter(line => !MANDATORY_DEDUCTIONS.has(line.code))
    .map(line => ({ description: line.label, amount: line.amount }));
  for (const line of payslip.earnings.filter(line => line.code === REIMBURSEMENT_CODE)) {
    // a reimbursement is paid with the salary but is not pay: shown as a negative deduction
    other.push({ description: line.label, amount: -line.amount });
  }

  const employerContributions: PayslipFundDeduction[] = payslip.employerContributions.map(line => ({
    description: line.label,
    amount: line.amount,
  }));

  const balance = (
    accrued: number | null,
    used: number,
    current: number | null,
  ): PayslipBalance | undefined =>
    current === null || accrued === null
      ? undefined
      : {
          previous: round2(current - accrued + used),
          accrued: round2(accrued),
          used,
          balance: round2(current),
        };
  const vacation = balance(payslip.vacationAccrued, payslip.vacationUsed, payslip.vacationBalance);
  const sick = balance(payslip.sickAccrued, payslip.sickUsed, payslip.sickBalance);

  const bank = worker.bankAccount;
  const hasBank = bank.bankNumber != null && bank.branchNumber != null && bank.accountNumber;
  if (!hasBank) {
    notes.push('No bank account on file: paid by cheque');
  }
  if (payslip.workDays == null) {
    notes.push('Days worked were not entered for the month');
  }
  if (payslip.lateMonths?.length) {
    notes.push(lateMonthsNote(payslip.lateMonths));
  }
  const name = splitName(worker);
  const hours = payslip.earnings.find(line => line.code === 'HOURLY_WAGE')?.quantity ?? undefined;

  return {
    period: payslip.month,
    ...(params.paymentDate ? { paymentDate: params.paymentDate } : {}),
    employer: employerDetails(params.employer, 'A payslip'),
    employee: {
      id: worker.nationalId ?? '',
      ...name,
      ...(workerAddress(worker) ? { address: workerAddress(worker) } : {}),
      startDate: worker.startDate,
      seniorityYears: seniorityYears(worker.startDate, payslip.month),
      ...(worker.jobPercentage == null ? {} : { jobPercent: worker.jobPercentage }),
      payBasis: payBasisOf(payslip),
      ...(maritalStatusOf(worker.maritalStatus)
        ? { maritalStatus: maritalStatusOf(worker.maritalStatus) }
        : {}),
    },
    work: {
      daysWorked: payslip.workDays ?? 0,
      ...(hours == null ? {} : { hoursWorked: hours }),
    },
    payments,
    grossPay: payslip.gross,
    deductions: {
      incomeTax: payslip.incomeTax,
      nationalInsurance: payslip.nationalInsuranceEmployee,
      healthInsurance: payslip.healthInsurance,
      ...(funds.length ? { funds } : {}),
      ...(other.length ? { other } : {}),
    },
    netPay: payslip.netToPay,
    employerContributions,
    bases: {
      taxableIncome: payslip.taxableIncome,
      nationalInsuranceIncome: payslip.insurableIncome,
      pensionableIncome: engine.pension.wage,
    },
    yearToDate: {
      grossPay: payslip.ytd.gross,
      taxableIncome: payslip.ytd.taxableIncome,
      nationalInsuranceIncome: payslip.ytd.insurableIncome,
      incomeTax: payslip.ytd.incomeTax,
      nationalInsurance: payslip.ytd.nationalInsurance,
      healthInsurance: payslip.ytd.health,
    },
    ...(vacation || sick
      ? { balances: { ...(vacation ? { vacation } : {}), ...(sick ? { sick } : {}) } }
      : {}),
    tax: {
      creditPoints: payslip.creditPoints,
      creditPointValue: getRules(payslip.month, { allowFallbackToLatestYear: true }).incomeTax
        .creditPointValue,
      marginalRatePercent: round2(engine.incomeTax.marginalRate * 100),
    },
    payment: hasBank
      ? {
          method: 'bank-transfer',
          bank: String(bank.bankNumber),
          branch: String(bank.branchNumber),
          account: String(bank.accountNumber),
        }
      : { method: 'cheque' },
    ...(notes.length ? { notes } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Form 101

/** The children of section ג and of requests 7 to 11 of Form 101: not yet 19 in the tax year. */
function childrenUnder19(
  children: EngineTaxProfile['children'],
  taxYear: number,
): EngineTaxProfile['children'] {
  return children.filter(child => {
    const age = taxYear - Number(child.birthDate.slice(0, 4));
    return age >= 0 && age <= 18;
  });
}

function childCounts(children: EngineTaxProfile['children'], taxYear: number): Form101ChildCounts {
  const counts: Form101ChildCounts = {};
  const add = (key: keyof Form101ChildCounts) => {
    counts[key] = (counts[key] ?? 0) + 1;
  };
  for (const { birthDate } of children) {
    const age = taxYear - Number(birthDate.slice(0, 4));
    if (age === 0) add('bornInTaxYear');
    else if (age >= 1 && age <= 2) add('age1To2');
    else if (age === 3) add('age3');
    else if (age >= 4 && age <= 5) add('age4To5');
    else if (age >= 6 && age <= 17) add('age6To17');
    else if (age === 18) add('age18');
  }
  return counts;
}

/**
 * Whether a child is claimed in section 7 of Form 101, for children at home. The form keeps it for a
 * married woman, a sole parent, and a parent in a single-parent family (single, divorced, widowed or
 * separated) who receives the child allowance for the child. Every other parent, a married father
 * among them, fills section 8 instead, also for children who live with them.
 */
function isSection7Child(
  child: EngineTaxProfile['children'][number],
  { soleParent }: EngineTaxProfile,
  gender: 'male' | 'female' | undefined,
  marital: MaritalStatus | undefined,
): boolean {
  if (!child.inCustody) {
    return false;
  }
  return soleParent || (marital === 'married' ? gender === 'female' : child.receivesChildAllowance);
}

/**
 * Sections 7 and 8 of Form 101: the children under 19, counted by age. A sole parent gets the credit
 * points of both parents, and claims the children at home in both sections. Section 8 has no box for
 * a child of 18, who gives points in section 7 only.
 */
function childrenClaimed(
  profile: EngineTaxProfile,
  gender: 'male' | 'female' | undefined,
  marital: MaritalStatus | undefined,
  taxYear: number,
): Pick<Form101Data['exemptions'], 'childrenInCustody' | 'childrenNotInCustody'> {
  const children = childrenUnder19(profile.children, taxYear);
  const inSection7 = (child: (typeof children)[number]) =>
    isSection7Child(child, profile, gender, marital);
  const section7 = childCounts(children.filter(inSection7), taxYear);
  const section8 = childCounts(
    children.filter(child => profile.soleParent || !inSection7(child)),
    taxYear,
  );
  delete section8.age18;
  return {
    ...(Object.keys(section7).length ? { childrenInCustody: section7 } : {}),
    ...(Object.keys(section8).length ? { childrenNotInCustody: section8 } : {}),
  };
}

/**
 * The children under 19 in field 80 of Form 126: with those of section 7 or of section 8. A sole
 * parent's children at home are counted a second time, in the fields for the children of one parent.
 */
function form126Children(
  profile: EngineTaxProfile,
  gender: 'male' | 'female' | undefined,
  marital: MaritalStatus | undefined,
  taxYear: number,
): NonNullable<Form126Employee['children']> {
  const { section7, section8 } = Object.groupBy(
    childrenUnder19(profile.children, taxYear),
    child => (isSection7Child(child, profile, gender, marital) ? 'section7' : 'section8'),
  );
  const atHome = section7 && childCounts(section7, taxYear);
  return {
    ...(atHome ? { marriedWomanOrAllowanceRecipient: atHome } : {}),
    ...(atHome && profile.soleParent ? { soleParent: atHome } : {}),
    ...(section8 ? { otherParent: childCounts(section8, taxYear) } : {}),
  };
}

/** Section ד asks for the start of work in the tax year: 1 January for who started before it. */
function startOfWorkInYear(startDate: string, year: number): string {
  const newYear = `${year}-01-01`;
  return startDate < newYear ? newYear : startDate;
}

/** The kinds of other income that Form 101 lists under the same name. The employee ticks others. */
const FORM_101_OTHER_INCOME: Record<string, Form101IncomeType | undefined> = {
  PARTIAL_JOB: 'partial',
  SCHOLARSHIP: 'scholarship',
  PENSION: 'pension',
  ALLOWANCE: 'pension',
};

/** Section ה. Without a profile it is not known whether there is other income. */
function otherIncomeOf(profile: EngineTaxProfile | null): Form101Data['otherIncome'] {
  if (!profile?.hasOtherIncome) {
    return profile ? { hasOtherIncome: false } : {};
  }
  const type = FORM_101_OTHER_INCOME[profile.otherIncomeKind ?? ''];
  return {
    hasOtherIncome: true,
    ...(type ? { types: [type] } : {}),
    creditPointsAgainst: profile.mainEmployer ? 'this-employer' : 'other-income',
  };
}

function serviceStart(release: string, months: number): string {
  const date = new Date(`${release}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date.toISOString().slice(0, 10);
}

/**
 * A pre-filled Form 101 from the worker and the tax profile. The profile keeps no names or ID
 * numbers of children, so section ג leaves them empty for the employee to write. Without a profile
 * it is not known whether there are children, and `children` is left out.
 *
 * A health fund that is not known is left out too, for the employee to fill in.
 *
 * Section 5 (a spouse without income) is left for the employee to tick: the form allows it only
 * when the spouse is of retirement age, disabled or blind, which the profile does not say. The form
 * has no section for a returning resident.
 */
export function form101FormData(params: {
  employer: PayrollEmployer;
  worker: FormWorker;
  year: number;
  taxProfile: EngineTaxProfile | null;
  /** the tax year of the profile, when it is before `year` (`taxProfileForForm101`) */
  factsFromYear?: number;
}): Form101Data {
  const { worker, year, taxProfile: profile } = params;
  const gender = formGender(worker);
  const marital = maritalStatusOf(profile?.maritalStatus ?? worker.maritalStatus);
  const resident = worker.israelResident ?? true;
  const exemptions: Form101Data['exemptions'] = { israeliResident: resident };
  const children = childrenUnder19(profile?.children ?? [], year);
  const childAtHome = children.some(child => child.inCustody);
  if (profile) {
    if (profile.disabled) exemptions.disabledOrBlind = {};
    if (profile.eligibleTown && profile.eligibleTownSince) {
      exemptions.eligibleTown = {
        town: profile.eligibleTown,
        residentSince: profile.eligibleTownSince,
      };
    }
    if (profile.newImmigrantSince) {
      exemptions.newImmigrant = { arrivalDate: profile.newImmigrantSince };
    }
    // sections 6 and 9 are for a parent with a child under 19 at home
    if (profile.singleParent && childAtHome) exemptions.singleParentFamily = true;
    if (profile.soleParent && childAtHome) exemptions.soleParent = true;
    if (profile.childMaintenancePercent && children.some(child => !child.inCustody)) {
      exemptions.supportingChildrenNotInCustody = true;
    }
    Object.assign(exemptions, childrenClaimed(profile, gender, marital, year));
    const disabledChildren = children.filter(child => child.disabled).length;
    if (disabledChildren) exemptions.childrenWithDisabilities = { count: disabledChildren };
    if (alimonyGivesPoint(profile)) exemptions.alimonyToFormerSpouse = true;
    // item 16 is on the form from 2026
    if (profile.combatReserveDaysPreviousYear && year >= 2026) {
      exemptions.reserveCombatant = {
        reserveDaysPreviousYear: profile.combatReserveDaysPreviousYear,
      };
    }
    if (profile.dischargedSoldierRelease) {
      const { dischargedSoldierRelease: serviceEnd, militaryServiceMonths: months } = profile;
      exemptions.dischargedSoldier = {
        // without the length of the service, the employee writes when it started
        ...(months == null ? {} : { serviceStart: serviceStart(serviceEnd, months) }),
        serviceEnd,
      };
    }
    const degree = [...profile.degrees].sort((a, b) =>
      b.completedOn.localeCompare(a.completedOn),
    )[0];
    if (degree) {
      exemptions.academicDegree = {
        kind: degree.kind === 'PROFESSIONAL_CERTIFICATE' ? 'vocational' : 'academic-degree',
        completionYear: Number(degree.completedOn.slice(0, 4)),
      };
    }
  }
  const certificate = profile?.coordinationCertificates.find(
    c => c.validFrom <= `${year}-12-31` && c.validTo >= `${year}-01-01`,
  );
  const phone = phoneDigits(worker.phone);
  const name = splitName(worker);
  const healthFund = formHealthFund(worker);

  return {
    taxYear: year,
    ...(params.factsFromYear ? { factsFromYear: params.factsFromYear } : {}),
    employer: employerDetails(params.employer, 'Form 101'),
    employee: {
      id: worker.nationalId ?? '',
      ...name,
      birthDate: worker.birthDate ?? '',
      ...(workerAddress(worker) ? { address: workerAddress(worker) } : {}),
      gender: gender ?? ('' as 'male'),
      maritalStatus: marital ?? ('' as 'single'),
      israeliResident: resident,
      kibbutzMember: worker.kibbutzMember ? 'income-transferred' : 'no',
      ...(healthFund ? { healthFund } : {}),
      ...(worker.email ? { email: worker.email } : {}),
      ...(phone ? { mobile: phone } : {}),
    },
    ...(profile
      ? {
          children: children.map(({ birthDate, inCustody, receivesChildAllowance }) => ({
            birthDate,
            inCustody,
            receivesChildAllowance,
          })),
        }
      : {}),
    incomeFromThisEmployer: {
      type: 'monthly',
      startDate: startOfWorkInYear(worker.startDate, year),
    },
    otherIncome: otherIncomeOf(profile),
    exemptions,
    ...(certificate ? { taxCoordination: { kind: 'assessing-officer-approval' } } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Form 106 and 126

function engineEmployeeOf(worker: FormWorker): Employee {
  const gender = formGender(worker);
  return {
    id: worker.id,
    name: worker.name,
    ...(worker.nationalId ? { nationalId: worker.nationalId } : {}),
    ...(gender ? { gender } : {}),
    ...(worker.birthDate ? { birthDate: worker.birthDate } : {}),
    startDate: worker.startDate,
    endDate: worker.endDate,
    controllingShareholder: worker.controllingShareholder,
  };
}

const engineOf = (payslips: readonly PayslipResult[]): EnginePayslip[] =>
  payslips.map(payslip => payslip.engine);

const sumOf = (payslips: readonly PayslipResult[], pick: (payslip: PayslipResult) => number) =>
  round2(payslips.reduce((total, payslip) => total + pick(payslip), 0));

/** Adds the salary records' amounts to the payslips' amount. */
const addingRecords =
  (recordedMonths: readonly RecordedFormMonth[]) =>
  (amount: number, pick: (month: RecordedFormMonth) => number) =>
    round2(recordedMonths.reduce((total, month) => total + pick(month), amount));

/** The months of a form, 1 to 12: those with a payslip and those with only a salary record. */
const monthsWorkedOf = (
  payslipMonths: readonly number[],
  recordedMonths: readonly RecordedFormMonth[],
) => [...payslipMonths, ...recordedMonths.map(m => monthNumberOf(m.month))].sort((x, y) => x - y);

/**
 * Form 106 of a worker and tax year: the year's finalized payslips, and the salary records of the
 * months that were not paid through a payroll run. A year with neither has no form.
 */
export function form106FormData(params: {
  employer: PayrollEmployer;
  worker: FormWorker;
  year: number;
  payslips: readonly PayslipResult[];
  recordedMonths?: readonly RecordedFormMonth[];
  /** the tax profile (Form 101) of the year, as it was at its end; null when there is none */
  taxProfile?: EngineTaxProfile | null;
}): Form106Data {
  const { worker, year, payslips, recordedMonths = [], taxProfile } = params;
  if (!payslips.length && !recordedMonths.length) {
    throw invalid(`There is no Form 106 for ${year}: no pay is recorded in that year.`);
  }
  const employer = employerDetails(params.employer, 'Form 106');
  const form = buildForm106({
    employee: engineEmployeeOf(worker),
    taxYear: year,
    payslips: engineOf(payslips),
    employer: { name: employer.name, withholdingFileNumber: employer.deductionFileNumber },
  });
  const { values, other } = form;
  const withRecords = addingRecords(recordedMonths);
  const insuredIncome = withRecords(values.insuredIncome, m => m.pensionWage);
  return {
    taxYear: year,
    employer,
    employee: {
      id: worker.nationalId ?? '',
      ...splitName(worker),
      ...(workerAddress(worker) ? { address: workerAddress(worker) } : {}),
      ...(worker.kibbutzMember ? { kibbutzMember: true } : {}),
    },
    monthsWorked: monthsWorkedOf(form.monthsWorked, recordedMonths),
    payments: {
      taxableSalary: withRecords(values.salary, m => m.taxableSalary),
      insuredIncome,
      pensionSalary: insuredIncome,
      pensionEmployerAmount: withRecords(
        sumOf(payslips, p => p.engine.pension.employer),
        m => m.pensionEmployer,
      ),
      pensionTaxableExcess: withRecords(
        sumOf(payslips, p => p.engine.imputed.employerPension),
        m => m.excess.employerPension,
      ),
      severanceEmployerAmount: withRecords(other.severanceEmployer, m => m.severance),
      severanceTaxablePart: withRecords(
        sumOf(payslips, p => p.engine.imputed.severance),
        m => m.excess.severance,
      ),
      employerPensionContributionsTotal: withRecords(
        values.employerPensionDeposits,
        m => m.pensionEmployer + m.severance,
      ),
      trainingFundSalary: withRecords(values.trainingFundSalary, m => m.trainingFundWage),
      trainingFundEmployerAmount: withRecords(
        other.trainingFundEmployer,
        m => m.trainingFundEmployer,
      ),
      trainingFundTaxableExcess: withRecords(
        sumOf(payslips, p => p.engine.imputed.trainingFund),
        m => m.excess.trainingFund,
      ),
      disabilityInsuranceEmployer: other.disabilityInsuranceEmployer,
    },
    deductions: {
      incomeTaxWithheld: withRecords(values.taxWithheld, m => m.incomeTax),
      employeePensionContribution: withRecords(
        values.employeePensionDeposits,
        m => m.pensionEmployee,
      ),
      nationalInsurance: withRecords(other.nationalInsurance, m => m.nationalInsurance),
      healthInsurance: withRecords(other.healthInsurance, m => m.health),
      // On the form from 2026. The profile counts only combat duty, the kind that gives credit
      // points, so 0 does not say that the worker did no reserve duty: the line stays empty.
      ...(taxProfile?.combatReserveDaysPreviousYear && year >= 2026
        ? { reserveDaysPreviousYear: taxProfile.combatReserveDaysPreviousYear }
        : {}),
      ...(values.convalescenceReduction
        ? { recuperationReduction: values.convalescenceReduction }
        : {}),
    },
    credits: { creditPoints: withRecords(other.creditPoints, m => m.creditPoints) },
  };
}

/** One worker of Form 126. */
export interface Form126Worker {
  worker: FormWorker;
  /** the finalized payslips of the year */
  payslips: readonly PayslipResult[];
  /** the months paid outside payroll runs, from their salary records */
  recordedMonths: readonly RecordedFormMonth[];
  /** the tax profile (Form 101) of the year, as it was at its end; null when there is none */
  taxProfile: EngineTaxProfile | null;
}

/**
 * How the year's tax was coordinated (field 115): by the assessing officer (a certificate's fixed
 * rate), by the employer (another employer's salary joined), or not at all.
 */
export function taxCoordinationOf(
  entry: Form126Worker,
): NonNullable<Form126Data['employees'][number]['taxCoordination']> {
  const { payslips, recordedMonths, taxProfile } = entry;
  if (
    payslips.some(p => p.engine.incomeTax.method === 'fixedRate') ||
    recordedMonths.some(m => certificateInMonth(taxProfile, m.month)?.taxRate != null)
  ) {
    return 'assessing-officer';
  }
  return payslips.some(p => p.engine.ytd.coordinationIncome > 0) ? 'yes' : 'no';
}

/**
 * Whether the year's surtax (field 117) is not known. A payslip states the surtax of the year up to
 * its month, so a year that ends with a payslip has it. A salary record keeps one amount of income
 * tax: when the year ends with one and the pay passes the threshold, part of the tax is surtax.
 */
export function surtaxNotRecorded({ worker, payslips, recordedMonths }: Form126Worker): boolean {
  const last = recordedMonths.at(-1)?.month;
  if (!last || payslips.some(p => p.month > last)) {
    return false;
  }
  const { surtaxAnnualThreshold } = getRules(last, { allowFallbackToLatestYear: true }).incomeTax;
  const pay =
    sumOf(payslips, p => p.taxableIncome + p.engine.reserveDutyPay) +
    recordedMonths.reduce((total, m) => total + m.taxableSalary, 0);
  return pay > (surtaxAnnualThreshold * monthsCountedInTaxYear(last, worker.startDate)) / 12;
}

/**
 * The pay Bituach Leumi contributions are due on: up to the monthly ceiling (field 126) and above it
 * (field 127). A one-off payment on a payslip counts in the months it is spread to, as its
 * contributions do.
 */
function nationalInsuranceIncomeOf({
  payslips,
  recordedMonths,
}: Pick<Form126Worker, 'payslips' | 'recordedMonths'>): { upToCeiling: number; above: number } {
  const byMonth = new Map<string, number>();
  const add = (month: string, amount: number) =>
    byMonth.set(month, (byMonth.get(month) ?? 0) + amount);
  for (const { month, engine } of payslips) {
    add(month, engine.bituachLeumi.insurableThisMonth);
    for (const share of engine.bituachLeumi.attributions) {
      add(share.month, share.amount);
    }
  }
  for (const { month, taxableSalary } of recordedMonths) {
    add(month, taxableSalary);
  }
  let upToCeiling = 0;
  let above = 0;
  for (const [month, amount] of byMonth) {
    const { maxInsurable } = getRules(month as YearMonth, {
      allowFallbackToLatestYear: true,
    }).bituachLeumi;
    upToCeiling += Math.min(amount, maxInsurable);
    above += Math.max(0, amount - maxInsurable);
  }
  return { upToCeiling: round2(upToCeiling), above: round2(above) };
}

/**
 * What a month adds to Form 126 in taxable pay and in tax. The file is in whole shekels, and the
 * employees' records have to add up to the monthly ones, so both total these rounded amounts.
 */
const monthlyPay = {
  ofPayslip: (p: PayslipResult) => Math.round(p.taxableIncome + p.engine.reserveDutyPay),
  ofRecord: (m: RecordedFormMonth) => Math.round(m.taxableSalary),
};
const monthlyTax = {
  ofPayslip: (p: PayslipResult) => Math.round(p.incomeTax),
  ofRecord: (m: RecordedFormMonth) => Math.round(m.incomeTax),
};
const totalOfMonths = (
  { payslips, recordedMonths }: Pick<Form126Worker, 'payslips' | 'recordedMonths'>,
  { ofPayslip, ofRecord }: typeof monthlyPay,
) => addingRecords(recordedMonths)(sumOf(payslips, ofPayslip), ofRecord);

/** The last month of the year that the worker was paid for. */
const lastMonthOf = ({ payslips, recordedMonths }: Form126Worker) =>
  [...payslips, ...recordedMonths]
    .map(({ month }) => month as YearMonth)
    .reduce((last, month) => (month > last ? month : last));

/** The tax bracket that the year's pay ends in, in percent (field 114). */
function marginalRatePercentOf(entry: Form126Worker, taxablePay: number): number {
  const last = lastMonthOf(entry);
  const tax = entry.payslips.find(p => p.month === last)?.engine.incomeTax;
  const brackets = scaleBrackets(
    getRules(last, { allowFallbackToLatestYear: true }).incomeTax.monthlyBrackets,
    monthsCountedInTaxYear(last, entry.worker.startDate),
  );
  // a certificate's fixed rate, or the highest rate without one, has no bracket
  const rate =
    tax && tax.method !== 'cumulative' ? tax.marginalRate : marginalRate(taxablePay, brackets);
  return Math.round(rate * 100);
}

/** The funds that the worker's pension deposits of the year went to (field 87). */
function pensionFundsCountOf({ payslips, recordedMonths }: Form126Worker): number {
  const deposits = [...payslips, ...recordedMonths].filter(
    month => month.pensionEmployee + month.pensionEmployer + month.severance > 0,
  );
  // a deposit whose fund is not on file went to one fund at least
  return deposits.length && Math.max(1, new Set(deposits.flatMap(d => d.pensionFundId ?? [])).size);
}

/** Whether this is the worker's main employer for Bituach Leumi, by month (field 130). */
function nationalInsuranceEmployerTypeOf({
  payslips,
  recordedMonths,
  taxProfile,
}: Form126Worker): NonNullable<Form126Employee['nationalInsuranceEmployerType']> {
  const secondary = [
    ...payslips.map(p => p.engine.bituachLeumi.employeeReducedThreshold === 0),
    ...recordedMonths.map(() => taxProfile?.mainEmployer === false),
  ];
  if (secondary.every(Boolean)) return 'secondary';
  return secondary.some(Boolean) ? 'mixed' : 'main';
}

/** What the credit points are given for, and the children they are given for (fields 52 to 80). */
function creditPointReasons(
  entry: Form126Worker,
  marital: MaritalStatus | undefined,
): Pick<Form126Employee, 'creditFlags' | 'jointHousehold' | 'children'> {
  const { worker, taxProfile: profile } = entry;
  // an additional job gives no credit points
  if (profile && !profile.mainEmployer) {
    return {};
  }
  const gender = formGender(worker);
  const month = lastMonthOf(entry);
  const { lines } = creditPointsFromForm101(
    form101FactsOf({
      gender: gender ?? 'male',
      israelResident: worker.israelResident ?? true,
      taxProfile: profile,
    }),
    month,
    { allowFallbackToLatestYear: true },
  );
  const givenFor = (code: CreditPointsLine['code']) => lines.some(line => line.code === code);
  return {
    creditFlags: {
      resident: givenFor('RESIDENT'),
      womanHalfPoint: givenFor('WOMAN'),
      spouseHasIncome: marital === 'married' && !!profile?.spouseHasIncome,
      singleParentFamily: givenFor('SINGLE_PARENT'),
      childMaintenance: givenFor('CHILD_MAINTENANCE'),
      alimony: givenFor('ALIMONY'),
      academicDegree: givenFor('DEGREE'),
      disabledRelative: givenFor('DISABLED_CHILD'),
    },
    ...(givenFor('SINGLE_PARENT') ? { jointHousehold: false } : {}),
    children: profile ? form126Children(profile, gender, marital, yearOf(month)) : {},
  };
}

/** A worker's address, one line such as `Street 5, City 1234567`, in the parts the file has. */
function addressParts(line: string): NonNullable<Form126Employee['address']> {
  const [, rest, zipCode] = /^(.*?)[\s,]*(\d{7}|\d{5})?$/s.exec(line.trim()) ?? [];
  const comma = rest?.lastIndexOf(',') ?? -1;
  const street = comma < 0 ? rest : rest.slice(0, comma).trim();
  const city = comma < 0 ? undefined : rest.slice(comma + 1).trim();
  return { ...(street && { street }), ...(city && { city }), ...(zipCode && { zipCode }) };
}

function form126Employee(
  entry: Form126Worker,
  record: ReturnType<typeof buildForm126>['employees'][number],
): Form126Employee {
  const { worker, payslips, recordedMonths, taxProfile } = entry;
  const { values, other } = record;
  const withRecords = addingRecords(recordedMonths);
  const sum = (pick: (payslip: PayslipResult) => number) => sumOf(payslips, pick);
  const monthsWorked = monthsWorkedOf(record.monthsWorked, recordedMonths);
  const maritalStatus = maritalStatusOf(worker.maritalStatus);

  // fields 26 to 40א add up to the taxable salary
  const salary = totalOfMonths(entry, monthlyPay);
  const pensionExcess = withRecords(
    sum(p => p.engine.imputed.employerPension),
    m => m.excess.employerPension,
  );
  const trainingFundExcess = withRecords(
    sum(p => p.engine.imputed.trainingFund),
    m => m.excess.trainingFund,
  );
  const taxedSeverance = withRecords(
    sum(p => p.engine.imputed.severance),
    m => m.excess.severance,
  );
  const carBenefit = sum(p =>
    p.engine.benefits
      .filter(benefit => benefit.code === BENEFIT_CATALOG.CAR.code)
      .reduce((total, benefit) => total + benefit.amount, 0),
  );
  const nationalInsuranceIncome = nationalInsuranceIncomeOf(entry);
  const additionalWages = withRecords(
    sum(p => p.engine.bituachLeumi.additionalPayments ?? 0),
    m => m.oneOffPay,
  );

  return {
    id: worker.nationalId ?? '',
    ...splitName(worker),
    ...(worker.address ? { address: addressParts(worker.address) } : {}),
    gender: formGender(worker) ?? ('' as 'male'),
    maritalStatus: maritalStatus ?? ('' as 'single'),
    birthDate: worker.birthDate ?? '',
    // 02: an additional job, whose credit points and tax brackets are used elsewhere
    jobType: taxProfile && !taxProfile.mainEmployer ? '02' : '01',
    startDate: worker.startDate,
    monthsWorked,
    ...(worker.kibbutzMember ? { kibbutzMember: true } : {}),
    taxCoordination: taxCoordinationOf(entry),
    ...(taxProfile ? { form101: 'electronic' } : {}),
    ...creditPointReasons(entry, maritalStatus),
    nationalInsuranceEmployerType: nationalInsuranceEmployerTypeOf(entry),
    ...(worker.controllingShareholder && monthsWorked.length
      ? {
          controllingShareholderMonths: { from: monthsWorked[0], to: monthsWorked.at(-1)! },
        }
      : {}),
    amounts: {
      regularPayments: [pensionExcess, trainingFundExcess, taxedSeverance, carBenefit].reduce(
        (rest, part) => rest - Math.round(part),
        salary,
      ),
      pensionExcess,
      trainingFundExcess,
      ...(taxedSeverance ? { taxedSeveranceContribution: taxedSeverance } : {}),
      ...(carBenefit ? { carBenefit } : {}),
      // all the imputed income, whatever field it is in
      allowances: withRecords(
        sum(p => p.imputedIncome),
        m => m.taxableSalary - m.gross,
      ),
      ...(additionalWages ? { additionalWages } : {}),
      creditPoints: round2(withRecords(other.creditPoints, m => m.creditPoints) / 12),
      creditPointsValue: withRecords(other.creditPointsValue, m => m.creditPointsValue),
      pensionSalary: withRecords(values.insuredIncome, m => m.pensionWage),
      employerPensionBenefits: withRecords(
        sum(p => p.engine.pension.employer),
        m => m.pensionEmployer,
      ),
      pensionFundsCount: pensionFundsCountOf(entry),
      employeePensionContribution: withRecords(
        values.employeePensionDeposits,
        m => m.pensionEmployee,
      ),
      trainingFundSalary: withRecords(values.trainingFundSalary, m => m.trainingFundWage),
      employerTrainingFund: withRecords(other.trainingFundEmployer, m => m.trainingFundEmployer),
      employeeTrainingFund: withRecords(other.trainingFundEmployee, m => m.trainingFundEmployee),
      employerDisabilityInsurance: other.disabilityInsuranceEmployer,
      employerPensionSeverance: withRecords(other.severanceEmployer, m => m.severance),
      marginalRatePercent: marginalRatePercentOf(entry, salary),
      incomeTaxWithheld: totalOfMonths(entry, monthlyTax),
      ...(surtaxNotRecorded(entry) ? {} : { surtax: other.surtax }),
      nationalInsurance: withRecords(other.nationalInsurance, m => m.nationalInsurance),
      healthInsurance: withRecords(other.healthInsurance, m => m.health),
      nationalInsuranceIncome: nationalInsuranceIncome.upToCeiling,
      ...(nationalInsuranceIncome.above
        ? { aboveCeilingExemptPayments: nationalInsuranceIncome.above }
        : {}),
      employerNationalInsurance: withRecords(
        sum(p => p.nationalInsuranceEmployer),
        m => m.nationalInsuranceEmployer,
      ),
    },
  };
}

/** The reports that a Form 126 file is sent as. */
export type Form126Report = 'ANNUAL' | 'BITUACH_LEUMI_YEAR' | 'BITUACH_LEUMI_HALF_YEAR';

/** How Bituach Leumi tells the reports apart (record 10, field 23א): a first file and a correction. */
const FORM_126_PERIOD = {
  BITUACH_LEUMI_HALF_YEAR: ['1', '21'],
  BITUACH_LEUMI_YEAR: ['2', '22'],
  ANNUAL: ['3', '23'],
} as const;

/** The last month that a Form 126 report covers. */
export const form126LastMonth = (report: Form126Report) =>
  report === 'BITUACH_LEUMI_HALF_YEAR' ? 6 : 12;

/** An address with the house number at the end of its street in a field of its own. */
function withHouseNumber(address: Address): Address {
  const [, street, houseNumber] =
    /^(.*\D)\s(\d{1,4}\s?[א-תA-Za-z]?)$/.exec(address.street?.trim() ?? '') ?? [];
  return street ? { ...address, street: street.trim(), houseNumber } : address;
}

/**
 * The data of the annual Form 126 file and its summary PDF: the year's finalized payslips, and the
 * salary records of the months that were not paid through a payroll run. What a record cannot say is
 * left empty; `form126Warnings` names those fields.
 */
export function form126FormData(params: {
  employer: PayrollEmployer;
  year: number;
  /** up to the last month of the report (`form126LastMonth`) */
  workers: readonly Form126Worker[];
  report?: Form126Report;
  /** replaces a report of the same kind that was filed before */
  correction?: boolean;
}): Form126Data {
  const { year } = params;
  const employer = employerDetails(params.employer, 'Form 126');
  const entries = params.workers.filter(
    entry => entry.payslips.length > 0 || entry.recordedMonths.length > 0,
  );
  const form = buildForm126({
    taxYear: year,
    employer: { name: employer.name, withholdingFileNumber: employer.deductionFileNumber },
    employees: entries.map(entry => ({
      employee: engineEmployeeOf(entry.worker),
      payslips: engineOf(entry.payslips),
    })),
  });
  const months: Form126Month[] = Array.from({ length: 12 }, (_, index) => {
    const month = form.months.find(m => m.month === index + 1);
    const inMonth = (m: { month: string }) => monthNumberOf(m.month as YearMonth) === index + 1;
    const recorded = entries.flatMap(entry => entry.recordedMonths.filter(inMonth));
    const paid = {
      payslips: entries.flatMap(entry => entry.payslips.filter(inMonth)),
      recordedMonths: recorded,
    };
    const withRecords = addingRecords(recorded);
    return {
      month: index + 1,
      employees: (month?.employeeCount ?? 0) + recorded.length,
      totalWages: totalOfMonths(paid, monthlyPay),
      taxWithheld: totalOfMonths(paid, monthlyTax),
      nationalInsuranceAndHealth: withRecords(
        month?.nationalInsuranceAndHealth ?? 0,
        m => m.nationalInsurance + m.health + m.nationalInsuranceEmployer,
      ),
    };
  });
  // whoever Tax Authority clerks can ask about the report: the contact of the payroll settings
  const contact = params.employer.settings?.contact;
  const contactPhone = phoneDigits(contact?.phone) ?? employer.phone;
  const email = employer.email ?? contact?.email;
  const landline = [employer.phone, contactPhone].find(phone => phone?.length === 9);
  const [first, corrected] = FORM_126_PERIOD[params.report ?? 'ANNUAL'];
  return {
    taxYear: year,
    employer: {
      name: employer.name,
      deductionFileNumber: employer.deductionFileNumber,
      ...(landline ? { phone: landline } : {}),
      ...(employer.address ? { address: withHouseNumber(employer.address) } : {}),
      ...(email ? { email: email.slice(0, 50) } : {}),
      nationalInsuranceFileNumber: nationalInsuranceFile(
        params.employer,
        employer.deductionFileNumber,
      ),
      legalStatus: 'company',
      // the employers' tax is for non-profits and public bodies
      employerTaxStatus: 'exempt',
      // a company's income-tax file has the number of the company
      ...(employer.companyId?.length === 9 ? { incomeTaxFileNumber: employer.companyId } : {}),
      ...(contactPhone && /^\d{9,10}$/.test(contactPhone) ? { preparerPhone: contactPhone } : {}),
    },
    nationalInsuranceReport: {
      period: params.correction ? corrected : first,
      // the first of the contracts that a report can be split into
      reportingContract: '01',
    },
    employees: entries.map((entry, index) => form126Employee(entry, form.employees[index])),
    months,
  };
}

// ---------------------------------------------------------------------------------------------
// Form 102

/**
 * Form 102 of a month, from its payslips as the calculator builds it: the regular report (code 01)
 * and, in a month with additional payments (convalescence pay, bonuses, wage differences), the
 * report of those payments (code 03), which payroll software files apart from the month's pay.
 */
export function form102Reports(params: {
  employer: PayrollEmployer;
  month: YearMonth;
  payslips: readonly PayslipResult[];
}): Form102Data[] {
  const { month, payslips } = params;
  const employer = employerDetails(params.employer, 'Form 102');
  const form = form102Of(month, payslips);
  const columnHealth = (column: 1 | 2 | 3) =>
    sumOf(
      payslips.filter(p => p.engine.bituachLeumi.form102Column === column),
      p => p.healthInsurance,
    );
  const additional = form.additionalPayments;
  const additionalOf = (index: 1 | 2 | 3) =>
    index === 1
      ? additional.regular
      : index === 2
        ? additional.controllingShareholders
        : additional.other;
  const column = (
    data: (typeof form.bituachLeumi)['regular'],
    index: 1 | 2 | 3,
  ): Form102NationalInsuranceColumn => {
    // the payslips' health, less the part on additional payments, which the code 03 report has
    const health = round2(columnHealth(index) - additionalOf(index).health);
    return {
      employees: data.employeeCount,
      totalWages: data.totalWages,
      reducedRateWages: data.wagesInReducedBand,
      nationalInsurance: round2(data.contributions - health),
      healthInsurance: health,
    };
  };
  const additionalColumn = (
    data: (typeof additional)['regular'],
  ): Form102NationalInsuranceColumn => ({
    employees: data.employeeCount,
    totalWages: data.totalWages,
    reducedRateWages: data.wagesInReducedBand,
    nationalInsurance: round2(data.contributions - data.health),
    healthInsurance: data.health,
  });
  const { regular, controllingShareholders, other } = form.bituachLeumi;
  const reportEmployer = {
    ...employer,
    nationalInsuranceFileNumber: nationalInsuranceFile(
      params.employer,
      employer.deductionFileNumber,
    ),
  };
  const reports: Form102Data[] = [
    {
      month,
      reportCode: '01',
      employer: reportEmployer,
      nationalInsurance: {
        regular: column(regular, 1),
        ...(controllingShareholders.employeeCount
          ? { controllingShareholders: column(controllingShareholders, 2) }
          : {}),
        ...(other.employeeCount ? { other: column(other, 3) } : {}),
      },
      incomeTax: {
        employees: form.incomeTax.employeeCount,
        // imputed income included, as Form 126 reports the month
        totalWages: form.incomeTax.taxableSalaries,
        taxWithheld: form.incomeTax.taxWithheld,
      },
    },
  ];
  const paidAdditional =
    additional.regular.employeeCount +
    additional.controllingShareholders.employeeCount +
    additional.other.employeeCount;
  if (paidAdditional) {
    reports.push({
      month,
      reportCode: '03',
      employer: reportEmployer,
      nationalInsurance: {
        regular: additionalColumn(additional.regular),
        ...(additional.controllingShareholders.employeeCount
          ? { controllingShareholders: additionalColumn(additional.controllingShareholders) }
          : {}),
        ...(additional.other.employeeCount ? { other: additionalColumn(additional.other) } : {}),
      },
    });
  }
  return reports;
}

/** The regular Form 102 report of a month (code 01). */
export function form102FormData(params: {
  employer: PayrollEmployer;
  month: YearMonth;
  payslips: readonly PayslipResult[];
}): Form102Data {
  return form102Reports(params)[0];
}

// ---------------------------------------------------------------------------------------------
// rendering

export type PayrollFormRequest =
  | {
      form: 'PAYSLIP';
      employer: PayrollEmployer;
      worker: FormWorker;
      payslip: PayslipResult;
      funds?: readonly PayrollFund[];
    }
  | {
      form: 'FORM_101';
      employer: PayrollEmployer;
      worker: FormWorker;
      year: number;
      taxProfile: EngineTaxProfile | null;
      factsFromYear?: number;
    }
  | {
      form: 'FORM_106';
      employer: PayrollEmployer;
      worker: FormWorker;
      year: number;
      payslips: readonly PayslipResult[];
      /** the months paid outside payroll runs, from their salary records */
      recordedMonths: readonly RecordedFormMonth[];
      /** the tax profile of the year, as it was at its end; null when there is none */
      taxProfile: EngineTaxProfile | null;
    }
  | {
      form: 'FORM_102';
      employer: PayrollEmployer;
      month: YearMonth;
      payslips: readonly PayslipResult[];
    }
  | {
      form: 'FORM_126';
      employer: PayrollEmployer;
      year: number;
      workers: readonly Form126Worker[];
    };

/** A default file name for a form. */
export function formFileName(form: PayrollFormKind, parts: (string | number | null)[]): string {
  const suffix = parts.filter(part => part !== null && part !== '').join('_');
  return `${form.toLowerCase()}${suffix ? `_${suffix}` : ''}.pdf`;
}

const FORM_TITLE: Record<PayrollFormKind, string> = {
  PAYSLIP: 'The payslip',
  FORM_101: 'Form 101',
  FORM_106: 'Form 106',
  FORM_102: 'Form 102',
  FORM_126: 'Form 126',
};

/** Renders a payroll form as a PDF. */
export function renderPayrollForm(request: PayrollFormRequest): Promise<Uint8Array> {
  return withFormErrors(FORM_TITLE[request.form], async () => {
    switch (request.form) {
      case 'PAYSLIP':
        return renderPayslip(payslipFormData(request));
      case 'FORM_101':
        return renderForm101(form101FormData(request));
      case 'FORM_106':
        return renderForm106(form106FormData(request));
      case 'FORM_102':
        return renderForm102Reports(form102Reports(request));
      case 'FORM_126':
        return renderForm126Summary(form126FormData(request));
    }
  });
}

/**
 * The Form 126 file, in the bytes that the Tax Authority and Bituach Leumi take. It has the name
 * payroll software gives it: the deduction file without the leading 9, and the year as extension.
 */
export async function form126File(
  params: Parameters<typeof form126FormData>[0],
): Promise<RenderedFile> {
  const { deductionFileNumber } = employerDetails(params.employer, 'Form 126');
  const content = await withFormErrors('The Form 126 file', () =>
    encodeReportFile(generateForm126File(form126FormData(params))),
  );
  return {
    fileName: `${deductionFileNumber.slice(1)}.${String(params.year % 100).padStart(3, '0')}`,
    mimeType: 'application/octet-stream',
    content,
  };
}

// ---------------------------------------------------------------------------------------------
// run files

export type RunFileKind = 'PENSION_UNIFORM_FILE' | 'BITUACH_LEUMI_REPORT' | 'MASAV' | 'FORM_102';

export interface RunFile extends RenderedFile {
  kind: RunFileKind;
  fundId: string | null;
}

export interface SkippedRunFile {
  kind: RunFileKind;
  fundId: string | null;
  reason: string;
}

export interface RunFilesResult {
  files: RunFile[];
  skipped: SkippedRunFile[];
}

export interface RunWorker {
  worker: FormWorker;
  payslip: PayslipResult;
  /** whether the pension account of the month has section 14 */
  section14: boolean;
  /** the day section 14 starts to apply; null when it applies from the start of employment */
  section14From: string | null;
}

/**
 * The 30-digit fund code of the uniform pension file: the managing company's number (9 digits),
 * the fund's code at the Capital Market Authority (15 digits) and 6 zeros. A code that is
 * already 30 digits is used as is.
 */
export function pensionFundCode(fund: PayrollFund): string | null {
  const otsar = digitsOnly(fund.otsarId);
  if (otsar.length === 30) {
    return otsar;
  }
  const company = digitsOnly(fund.managingCompanyId);
  if (!otsar || otsar.length > 15 || !company || company.length > 9) {
    return null;
  }
  return `${company.padStart(9, '0')}${otsar.padStart(15, '0')}000000`;
}

const guid = () => randomUUID().toUpperCase();

/** How a fund was paid its deposits of a month, as far as it is known. */
export interface FundPayment {
  date?: string | null;
  /** the bank's reference of the transfer (Hebrew: אסמכתא) */
  reference?: string | null;
}

/** The value date of deposits not paid yet: the 15th of the next month (the legal deadline). */
function depositValueDate(month: YearMonth): string {
  return `${nextMonth(month)}-15`;
}

/**
 * The reference of a transfer whose bank reference is not known, one for each fund and date: the
 * employer, the last four digits of the fund's approval number and the date, as payroll software
 * makes it.
 */
function transferReference(companyId: string, fundCode: string, date: string): string {
  return `0${companyId.padStart(9, '0')}${fundCode.slice(20, 24)}${date.replaceAll('-', '').slice(2)}`;
}

/**
 * Section 14 as the pension file states it: from the start of employment, or from a later date,
 * which it then has to give. A month before that date is still without section 14. A training fund
 * holds no severance pay, so its file always says there is none.
 */
function pensionSection14(
  { worker, section14, section14From }: RunWorker,
  kind: 'pension' | 'training-fund',
  month: YearMonth,
): Pick<PensionDepositEmployee, 'section14' | 'section14Date'> {
  if (kind === 'training-fund' || !section14) {
    return { section14: 'not-signed' };
  }
  if (!section14From || section14From <= worker.startDate) {
    return { section14: 'from-start' };
  }
  return monthOfDate(section14From) > month
    ? { section14: 'not-signed' }
    : { section14: 'from-date', section14Date: section14From };
}

function pensionEmployee(
  entry: RunWorker,
  kind: 'pension' | 'training-fund',
  month: YearMonth,
): PensionDepositEmployee {
  const { worker, payslip } = entry;
  const engine = payslip.engine;
  const wage = kind === 'pension' ? engine.pension.wage : engine.trainingFund.wage;
  const rate = (amount: number) => (wage ? round2((amount / wage) * 100) : undefined);
  const component = (
    componentKind: PensionDepositComponent['kind'],
    amount: number,
  ): PensionDepositComponent[] =>
    amount
      ? [
          {
            kind: componentKind,
            amount: round2(amount),
            ...(rate(amount) === undefined ? {} : { ratePercent: rate(amount) }),
            recordId: guid(),
          },
        ]
      : [];
  const components =
    kind === 'pension'
      ? [
          ...component('employee', engine.pension.employee),
          // a pension fund (not an insurance product) takes the disability cover in the employer part
          ...component('employer', engine.pension.employer + engine.pension.disability),
          ...component('severance', engine.pension.severance),
        ]
      : [
          ...component('employee', engine.trainingFund.employee),
          ...component('employer', engine.trainingFund.employer),
        ];
  const policy = kind === 'pension' ? worker.pensionPolicyNumber : worker.trainingFundPolicyNumber;
  const ending = worker.endDate && worker.endDate.startsWith(month);
  return {
    idType: 'id',
    id: worker.nationalId ?? '',
    ...splitName(worker),
    birthDate: worker.birthDate ?? '',
    email: worker.email ?? '',
    mobile: phoneDigits(worker.phone) ?? '',
    gender: formGender(worker) ?? ('' as 'male'),
    employmentStartDate: worker.startDate,
    ...pensionSection14(entry, kind, month),
    salaryMonth: month,
    salary: wage,
    status: ending ? 'left-job' : 'monthly',
    ...(ending ? { statusStartDate: worker.endDate!, lastDeposit: true } : {}),
    ...(worker.jobPercentage ? { jobPercent: worker.jobPercentage } : {}),
    ...(payslip.workDays == null ? {} : { workDays: Math.min(31, Math.round(payslip.workDays)) }),
    ...(policy ? { policyOrAccountNumber: policy } : {}),
    components,
  };
}

/**
 * Refuses a pension file that misses details which the owner has to fill in, and says where. The
 * file's own validation names the fields of the file instead.
 */
function assertPensionFileDetails(employer: PayrollEmployer, entries: readonly RunWorker[]) {
  const { contact, bank } = employer.settings ?? { contact: null, bank: null };
  const settings = [
    contact?.firstName,
    contact?.lastName,
    contact?.phone ?? employer.phone,
    contact?.mobile,
    contact?.email ?? employer.email,
    bank?.bankNumber,
    bank?.branchNumber,
    bank?.accountNumber,
  ];
  if (settings.some(value => value == null || value === '')) {
    throw invalid(
      'The pension files need the contact person (name, phone, mobile and email) and the bank account of the payroll settings',
    );
  }
  const incomplete = entries
    .map(({ worker }) => worker)
    .filter(
      worker =>
        !worker.nationalId ||
        !worker.birthDate ||
        !worker.email ||
        !worker.phone ||
        !formGender(worker),
    );
  if (incomplete.length) {
    throw invalid(
      `The pension files need the ID number, birth date, gender, email and mobile number of each employee: fill in what is missing on the worker page of ${incomplete.map(worker => worker.name).join(', ')}`,
    );
  }
}

/** The uniform pension file (ממשק אחיד) of one fund for a month. */
export function pensionFileData(params: {
  employer: PayrollEmployer;
  month: YearMonth;
  fund: PayrollFund;
  fundCode: string;
  entries: readonly RunWorker[];
  payment?: FundPayment | null;
  /** tells apart the files of one day, from 1 */
  fileSequence: number;
  now: Date;
}): PensionDepositFileData {
  const { employer, month, fund } = params;
  const details = employerDetails(employer, 'The pension file');
  const settings = employer.settings!;
  const contact = {
    firstName: settings.contact.firstName ?? '',
    lastName: settings.contact.lastName ?? '',
    phone: phoneDigits(settings.contact.phone ?? employer.phone) ?? '',
    email: settings.contact.email ?? employer.email ?? '',
    ...(phoneDigits(settings.contact.mobile)
      ? { mobile: phoneDigits(settings.contact.mobile)! }
      : {}),
  };
  const kind = fund.type === 'training_fund' ? 'training-fund' : 'pension';
  const companyId = details.companyId ?? '';
  const valueDate = params.payment?.date ?? depositValueDate(month);
  const deposit: PensionDeposit = {
    fundCode: params.fundCode,
    productType: kind,
    ...(kind === 'pension' ? { pensionKind: 'comprehensive' } : {}),
    action: 'regular',
    // an employer without MASAV codes transfers the money at its bank
    paymentMethod:
      settings.masavInstitutionCode && settings.masavSenderCode ? 'masav' : 'bank-transfer',
    valueDate,
    transferReference:
      params.payment?.reference ?? transferReference(companyId, params.fundCode, valueDate),
    recordId: guid(),
    fundNameAtEmployer: fund.name.slice(0, 50),
    employees: params.entries.map(entry => pensionEmployee(entry, kind, month)),
  };
  return {
    salaryMonth: month,
    createdAt: instantToLocalDateTime(params.now),
    environment: 'production',
    fileSequence: params.fileSequence,
    sender: { kind: 'employer', idType: 'company', id: companyId, name: details.name, contact },
    employer: {
      idType: 'company',
      id: companyId,
      deductionFileNumber: details.deductionFileNumber,
      name: details.name,
      contact,
      ...(settings.masavInstitutionCode ? { masavCode: settings.masavInstitutionCode } : {}),
      bank: {
        bank: settings.bank.bankNumber ?? 0,
        branch: settings.bank.branchNumber == null ? '' : String(settings.bank.branchNumber),
        account: settings.bank.accountNumber ?? '',
      },
    },
    deposits: [deposit],
  };
}

/** The Bituach Leumi monthly per-employee sheet of a month. */
export function bituachLeumiFileData(params: {
  employer: PayrollEmployer;
  month: YearMonth;
  entries: readonly RunWorker[];
}): BituachLeumiMonthlyData {
  const { month } = params;
  const details = employerDetails(params.employer, 'The Bituach Leumi report');
  const settings = params.employer.settings;
  return {
    month,
    employer: {
      name: details.name,
      deductionFileNumber: details.deductionFileNumber,
      ...(settings?.nationalInsuranceFileNumber
        ? { nationalInsuranceFileNumber: settings.nationalInsuranceFileNumber }
        : {}),
    },
    employees: params.entries.map(({ worker, payslip }) => {
      const engine = payslip.engine;
      const ending = worker.endDate && worker.endDate.startsWith(month);
      return {
        id: worker.nationalId ?? '',
        ...splitName(worker),
        birthDate: worker.birthDate ?? '',
        employmentStartDate: worker.startDate,
        ...(worker.jobPercentage ? { jobPercent: worker.jobPercentage } : {}),
        ...(payslip.workDays == null ? {} : { workDays: payslip.workDays }),
        regularWages: engine.bituachLeumi.insurableThisMonth,
        nationalInsuranceWages: payslip.insurableIncome,
        nationalInsurance: payslip.nationalInsuranceEmployee,
        healthInsurance: payslip.healthInsurance,
        ...(payslip.vacationUsed ? { vacationDays: payslip.vacationUsed } : {}),
        ...(payslip.sickUsed ? { sickDays: payslip.sickUsed } : {}),
        employerType: engine.bituachLeumi.employeeReducedThreshold === 0 ? 'secondary' : 'main',
        controllingShareholder: worker.controllingShareholder,
        ...(ending ? { termination: { date: worker.endDate! } } : {}),
      };
    }),
  };
}

/** The MASAV salary transfer of the workers that have a bank account on file. */
export function masavFileInput(params: {
  employer: PayrollEmployer;
  month: YearMonth;
  entries: readonly RunWorker[];
  paymentDate: string;
  now: Date;
}): { input: MasavCreditFileInput; withoutBank: string[] } {
  const settings = params.employer.settings!;
  const payments: MasavPayment[] = [];
  const withoutBank: string[] = [];
  for (const { worker, payslip } of params.entries) {
    const bank = worker.bankAccount;
    if (bank.bankNumber == null || bank.branchNumber == null || !bank.accountNumber) {
      withoutBank.push(worker.name);
      continue;
    }
    if (payslip.netToPay <= 0) {
      continue;
    }
    payments.push({
      beneficiaryName: worker.name,
      beneficiaryId: worker.nationalId ?? '',
      bankCode: String(bank.bankNumber),
      branchCode: String(bank.branchNumber),
      accountNumber: String(bank.accountNumber),
      amountAgorot: Math.round(payslip.netToPay * 100),
      reference: worker.nationalId ?? undefined,
      periodFrom: params.month,
      periodTo: params.month,
    });
  }
  return {
    input: {
      institution: {
        institutionCode: settings.masavInstitutionCode ?? '',
        senderCode: settings.masavSenderCode ?? '',
        name: params.employer.name,
      },
      paymentDate: params.paymentDate,
      creationDate: params.now.toISOString().slice(0, 10),
      payments,
    },
    withoutBank,
  };
}

/**
 * The default salary payment date: the 9th of the next month (the legal deadline), or today when
 * that has passed (a transfer cannot be dated in the past).
 */
export function defaultPaymentDate(month: YearMonth, now: Date = new Date()): string {
  const deadline = `${nextMonth(month)}-09`;
  const today = now.toISOString().slice(0, 10);
  return deadline < today ? today : deadline;
}

async function attempt(
  result: RunFilesResult,
  kind: RunFileKind,
  fundId: string | null,
  build: () => RenderedFile | Promise<RenderedFile>,
) {
  try {
    result.files.push({ kind, fundId, ...(await build()) });
  } catch (error) {
    if (error instanceof GraphQLError) {
      result.skipped.push({ kind, fundId, reason: error.message });
      return;
    }
    throw error;
  }
}

/**
 * The files of a month's run: a uniform pension file per fund, the Bituach Leumi monthly sheet,
 * the Form 102 PDF and the MASAV salary transfer. A file whose data is missing or invalid is
 * skipped with the reason; the others are still produced.
 */
export async function buildRunFiles(params: {
  employer: PayrollEmployer;
  month: YearMonth;
  entries: readonly RunWorker[];
  funds: readonly PayrollFund[];
  paymentDate?: string | null;
  /** how each fund was paid; without it the file has the last day to pay */
  fundPayment?: (fundId: string) => FundPayment | null;
  now?: Date;
}): Promise<RunFilesResult> {
  const { employer, month, entries } = params;
  const now = params.now ?? new Date();
  const result: RunFilesResult = { files: [], skipped: [] };
  const payslips = entries.map(entry => entry.payslip);
  const encode = (text: string) => new TextEncoder().encode(text);

  // a uniform pension file per fund
  const byFund = new Map<string, RunWorker[]>();
  for (const entry of entries) {
    const { payslip } = entry;
    const pensionTotal = payslip.pensionEmployee + payslip.pensionEmployer + payslip.severance;
    if (payslip.pensionFundId && pensionTotal > 0) {
      byFund.set(payslip.pensionFundId, [...(byFund.get(payslip.pensionFundId) ?? []), entry]);
    }
    const trainingTotal = payslip.trainingFundEmployee + payslip.trainingFundEmployer;
    if (payslip.trainingFundId && trainingTotal > 0) {
      byFund.set(payslip.trainingFundId, [...(byFund.get(payslip.trainingFundId) ?? []), entry]);
    }
  }
  for (const [index, [fundId, fundEntries]] of [...byFund].entries()) {
    await attempt(result, 'PENSION_UNIFORM_FILE', fundId, () => {
      const fund = params.funds.find(candidate => candidate.id === fundId);
      if (!fund) {
        throw invalid(`Fund ${fundId} was not found`);
      }
      const fundCode = pensionFundCode(fund);
      if (!fundCode) {
        throw invalid(
          `The pension file of ${fund.name} needs the approval number and the managing company number of the fund: enter them on the page of the pension and training funds`,
        );
      }
      // the first thing every file needs, with a message of its own
      employerDetails(employer, 'The pension file');
      assertPensionFileDetails(employer, fundEntries);
      return withFormErrors(`The pension file of ${fund.name}`, () => {
        const data = pensionFileData({
          employer,
          month,
          fund,
          fundCode,
          entries: fundEntries,
          payment: params.fundPayment?.(fundId),
          fileSequence: index + 1,
          now,
        });
        return {
          fileName: pensionDepositFileName(data),
          mimeType: 'application/xml',
          content: encode(generatePensionDepositFile(data)),
        };
      });
    });
  }

  await attempt(result, 'BITUACH_LEUMI_REPORT', null, () =>
    withFormErrors('The Bituach Leumi report', () => ({
      fileName: `bituach_leumi_${month}.csv`,
      mimeType: 'text/csv',
      content: encode(
        generateBituachLeumiMonthlyFile(bituachLeumiFileData({ employer, month, entries })),
      ),
    })),
  );

  await attempt(result, 'FORM_102', null, async () => ({
    fileName: formFileName('FORM_102', [month]),
    mimeType: PDF,
    content: await renderPayrollForm({ form: 'FORM_102', employer, month, payslips }),
  }));

  await attempt(result, 'MASAV', null, () => {
    const settings = employer.settings;
    if (!settings?.masavInstitutionCode || !settings.masavSenderCode) {
      throw invalid(
        'The MASAV file needs the institution and sender codes in the employer settings',
      );
    }
    const { input, withoutBank } = masavFileInput({
      employer,
      month,
      entries,
      paymentDate: params.paymentDate ?? defaultPaymentDate(month, now),
      now,
    });
    if (!input.payments.length) {
      throw invalid('No worker of the run has a bank account on file');
    }
    if (withoutBank.length) {
      result.skipped.push({
        kind: 'MASAV',
        fundId: null,
        reason: `Left out of the MASAV file, no bank account on file: ${withoutBank.join(', ')}`,
      });
    }
    return withFormErrors('The MASAV file', () => ({
      fileName: `masav_${month}.msv`,
      mimeType: 'application/octet-stream',
      content: generateMasavCreditFile(input).bytes,
    }));
  });

  return result;
}
