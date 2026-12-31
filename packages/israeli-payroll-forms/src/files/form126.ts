import {
  validateAddress,
  type Address,
  type Gender,
  type IsoDate,
  type MaritalStatus,
} from '../common.js';
import { PayrollFormValidationError } from '../errors.js';
import type { Form101ChildCounts } from '../forms/form101.js';
import { Validator } from '../validate.js';
import { checkLayout, FixedWidthError, writeRecord, type FieldValues } from './fixed-width.js';
import { RECORD_10, RECORD_20, RECORD_30, RECORD_40, RECORD_50 } from './form126-layout.js';

/** Characters per record, CR LF included. */
export const FORM_126_RECORD_LENGTH = 966;
const DATA_LENGTH = 964;
const CRLF = '\r\n';

/**
 * Annual amounts of one employee, in shekels (written as whole shekels). Each key names its record-20
 * field number in the Form 126 specification.
 */
export interface Form126EmployeeAmounts {
  /** 26: payments taxed at regular rates not itemised below. */
  regularPayments?: number;
  /** 27 */
  carBenefit?: number;
  /** 28 */
  expenseReimbursement?: number;
  /** 29 */
  overtime?: number;
  /** 30: taxed loss-of-work-capacity contribution above the cap. */
  disabilityInsuranceExcess?: number;
  /** 32: taxed pension contribution above the cap. */
  pensionExcess?: number;
  /** 33: taxed training-fund contribution above the cap. */
  trainingFundExcess?: number;
  /** 34: payments at a special rate. */
  specialRatePayments?: number;
  /** 35 */
  sabbaticalAdvance?: number;
  /** 36 */
  industrialShiftReducedTax?: number;
  /** 37 */
  industrialShiftRegularTax?: number;
  /** 38: tax-exempt payments. */
  exemptPayments?: number;
  /** 40: exempt under section 9(5). */
  exemptSection9_5?: number;
  /** 40א: taxed severance contribution (adds to the total, field 39). */
  taxedSeveranceContribution?: number;
  /**
   * 40ב: benefits in kind and other imputed income (קצובות) charged to the employee, part of the
   * amounts above. Defaults to fields 27, 30, 32 and 33.
   */
  allowances?: number;
  /** 42 */
  professionalLiabilityInsurance?: number;
  /** 44 (Form 106 code 135) */
  selfEmployedPensionDeduction?: number;
  /** 45 (code 036) */
  lifeInsurance?: number;
  /** 49 (code 268) */
  selfEmployedPensionCredit?: number;
  /** 49א (code 011/012) */
  salaryReduction?: number;
  /** 50 (code 011/012) */
  recuperationReduction?: number;
  /** 51 (code 140) */
  survivorsInsurance?: number;
  /** 51א */
  reserveDutyDeduction?: number;
  /** 51ב */
  employerRecuperationShare?: number;
  /** 77: credit points weighted over the year (the months' points divided by 12), e.g. 2.25. */
  creditPoints?: number;
  /** 78: value of the credit points, whole shekels. */
  creditPointsValue?: number;
  /** 84 */
  womenEmploymentLawPensionSalary?: number;
  /** 85 (code 244/245): salary that is the basis for pension contributions. */
  pensionSalary?: number;
  /** 86 (code 248/249 with 99א): employer pension contribution, benefits. */
  employerPensionBenefits?: number;
  /** 87 */
  pensionFundsCount?: number;
  /** 88 */
  womenEmploymentLawTrainingFundSalary?: number;
  /** 89 (code 045): employee pension contribution. */
  employeePensionContribution?: number;
  /** 90 (code 218/219) */
  trainingFundSalary?: number;
  /** 91 */
  employerTrainingFund?: number;
  /** 93 */
  employeeTrainingFund?: number;
  /** 94 */
  disabilityInsuranceSalary?: number;
  /** 95 */
  employerDisabilityInsurance?: number;
  /** 98 */
  employeeDisabilityInsurance?: number;
  /** 99א (code 248/249 with 86): employer pension contribution, severance. */
  employerPensionSeverance?: number;
  /** 99ב */
  employerSeveranceTopUp?: number;
  /** 109 (code 037) */
  donations?: number;
  /** 113 */
  specialRatePercent?: number;
  /** 114 */
  marginalRatePercent?: number;
  /** 116 (code 042): total income tax withheld. */
  incomeTaxWithheld?: number;
  /** 117 */
  surtax?: number;
  /** 117א */
  unionDues?: number;
  /** 120 */
  payrollTax?: number;
  /** 121 */
  payrollTaxExemptPayments?: number;
  /** 123 */
  nationalInsuranceExemptPayments?: number;
  /** 124: NI deducted from the employee, health excluded. */
  nationalInsurance?: number;
  /** 125 */
  healthInsurance?: number;
  /** 126: payments subject to NI up to the ceiling. */
  nationalInsuranceIncome?: number;
  /** 127 */
  aboveCeilingExemptPayments?: number;
  /** 133א: employer NI contribution. */
  employerNationalInsurance?: number;
  /** 133ב */
  priorYearsDifferences?: number;
  /** 133ג */
  priorYearsDifferencesYear?: number;
  /** 134: one-off pay (convalescence pay, bonuses), part of the amounts above. */
  additionalWages?: number;
}

const MARITAL_CODES: Record<MaritalStatus, string> = {
  single: '10',
  married: '20',
  divorced: '30',
  widowed: '40',
  separated: '70',
};

export interface Form126Employee {
  /** ID number; foreign workers without one give `foreignWorker` and `'0'`. */
  id: string;
  foreignWorker?: {
    countryCode: string;
    passportNumber: string;
    kind: 'foreign' | 'palestinian';
    workPermit?: boolean;
  };
  lastName: string;
  firstName: string;
  /** Street with house number, city, zip (the first five digits of a 7-digit code are written). */
  address?: { street?: string; city?: string; zipCode?: string };
  gender: Gender;
  /** Status at the end of the year. */
  maritalStatus: MaritalStatus;
  /** The day it changed during the year and the status before. Without them, it was so all year. */
  maritalStatusChangeDate?: IsoDate;
  previousMaritalStatus?: MaritalStatus;
  birthDate: IsoDate;
  spouse?: { id?: string; firstName?: string; birthDate?: IsoDate };
  /** Job type (סוג משרה), field 22: `01` sole job, `02` additional job, `03` daily, `04` pension… */
  jobType: string;
  startDate?: IsoDate;
  /** Months (1–12) worked in the year. All twelve are written as `N`. */
  monthsWorked: number[];
  employeeNumber?: string;
  kibbutzMember?: boolean;
  /** Field 115. */
  taxCoordination?: 'yes' | 'no' | 'assessing-officer';
  /** Field 122ה. */
  form101?: 'electronic' | 'manual' | 'not-filled' | 'not-required';
  /** Field 130. */
  nationalInsuranceEmployerType?: 'main' | 'secondary' | 'mixed';
  /** Field 131: controlling-holder months, from and to (1–12). */
  controllingShareholderMonths?: { from: number; to: number };
  /**
   * What the credit points are given for: `true` is written as 1 (yes). The fields have no value for
   * "not known", so `false` and an absent flag are both written as 2 (no).
   */
  creditFlags?: {
    /** 52: resident of Israel. */
    resident?: boolean;
    /** 53: the half point of a woman. */
    womanHalfPoint?: boolean;
    /** 56: the spouse has income. */
    spouseHasIncome?: boolean;
    /** 63 */
    singleParentFamily?: boolean;
    /** 64: maintenance for children who are not in the employee's custody. */
    childMaintenance?: boolean;
    /** 65: alimony to a former spouse. */
    alimony?: boolean;
    /** 66: the employee or the spouse is 16 to 18. */
    youngSpouse?: boolean;
    /** 69: an academic degree or professional studies. */
    academicDegree?: boolean;
    /** 72: a disabled relative. */
    disabledRelative?: boolean;
  };
  /**
   * Field 71, runs a household with another person: `false` is written as 1 (no), which a parent who
   * claims field 63 states. 2 (yes) otherwise, as accepted files have it for everyone else.
   */
  jointHousehold?: boolean;
  /** Children by their age in the tax year, in the group of field 80 the parent belongs to. */
  children?: {
    /**
     * 80ב–80ז: at home with a married woman, a single parent who receives the child allowance, or a
     * sole parent.
     */
    marriedWomanOrAllowanceRecipient?: Form101ChildCounts;
    /** 80ח–80יב: of any other parent, a married father among them. */
    otherParent?: Form101ChildCounts;
    /**
     * 80יג–80יז: at home with a sole parent (הורה יחיד). The layout counts them out of the children in
     * 80ב–80ו, so give them in both.
     */
    soleParent?: Form101ChildCounts;
  };
  amounts: Form126EmployeeAmounts;
}

/** One record 50: the monthly Form 102 totals. */
export interface Form126Month {
  /** 1–12, or 13 bonus, 14 previous-year differences, 15 prior-years differences, 16 severance. */
  month: number;
  employees: number;
  /** Total salary (Form 102 column ד / ז). */
  totalWages: number;
  /** Income tax withheld (column ב). */
  taxWithheld: number;
  /** NI and health including the employee's share (column ו). */
  nationalInsuranceAndHealth: number;
  /** Employer tax and foreign-worker levy (column ג). */
  employerTax?: number;
  managersBonusWages?: number;
  managersBonusTax?: number;
}

export interface Form126Data {
  taxYear: number;
  /** Sub-unit (אגד) number; 0 when there is none. */
  branchNumber?: number;
  employer: {
    name: string;
    deductionFileNumber: string;
    phone?: string;
    address?: Address;
    /** Defaults to `address`. */
    mailingAddress?: Address;
    poBox?: string;
    fax?: string;
    email?: string;
    eilatFreeTradeZone?: boolean;
    employerTaxStatus?: 'exempt' | 'liable';
    legalStatus?: 'company' | 'individual' | 'partnership' | 'association' | 'public-authority';
    /** Income-tax file of the business (record 40 field 9). */
    incomeTaxFileNumber?: string;
    /** Bituach Leumi deduction file, 11 digits (written in every record at 878–888). */
    nationalInsuranceFileNumber?: string;
    /** Plant number at a service bureau. */
    plantNumber?: string;
    /** Phone of whoever prepared the report. */
    preparerPhone?: string;
    supplementaryReport?: boolean;
  };
  /**
   * What Bituach Leumi reads in the file (record 10 fields 23א, 23ב). The Tax Authority ignores it,
   * so the final annual file (period 3) can go to both.
   */
  nationalInsuranceReport?: {
    /**
     * `1` January to June (due 18 July), `2` the whole year, first report (due 18 January), `3` the
     * whole year, final (due 30 April). `21`, `22` and `23` replace the matching earlier report.
     */
    period: '1' | '21' | '2' | '22' | '3' | '23';
    /** The number of the reporting contract, which a corrected file repeats; `01` for the only one. */
    reportingContract?: string;
  };
  employees: Form126Employee[];
  /** At least the twelve months 1–12. */
  months: Form126Month[];
}

/** The amounts written as given. Fields 39, 40ב and 77 are worked out in `employeeRecord`. */
const AMOUNT_FIELDS: [keyof Form126EmployeeAmounts, string][] = [
  ['regularPayments', '26'],
  ['carBenefit', '27'],
  ['expenseReimbursement', '28'],
  ['overtime', '29'],
  ['disabilityInsuranceExcess', '30'],
  ['pensionExcess', '32'],
  ['trainingFundExcess', '33'],
  ['specialRatePayments', '34'],
  ['sabbaticalAdvance', '35'],
  ['industrialShiftReducedTax', '36'],
  ['industrialShiftRegularTax', '37'],
  ['exemptPayments', '38'],
  ['exemptSection9_5', '40'],
  ['taxedSeveranceContribution', '40א'],
  ['professionalLiabilityInsurance', '42'],
  ['selfEmployedPensionDeduction', '44'],
  ['lifeInsurance', '45'],
  ['selfEmployedPensionCredit', '49'],
  ['salaryReduction', '49א'],
  ['recuperationReduction', '50'],
  ['survivorsInsurance', '51'],
  ['reserveDutyDeduction', '51א'],
  ['employerRecuperationShare', '51ב'],
  ['creditPointsValue', '78'],
  ['womenEmploymentLawPensionSalary', '84'],
  ['pensionSalary', '85'],
  ['employerPensionBenefits', '86'],
  ['pensionFundsCount', '87'],
  ['womenEmploymentLawTrainingFundSalary', '88'],
  ['employeePensionContribution', '89'],
  ['trainingFundSalary', '90'],
  ['employerTrainingFund', '91'],
  ['employeeTrainingFund', '93'],
  ['disabilityInsuranceSalary', '94'],
  ['employerDisabilityInsurance', '95'],
  ['employeeDisabilityInsurance', '98'],
  ['employerPensionSeverance', '99א'],
  ['employerSeveranceTopUp', '99ב'],
  ['donations', '109'],
  ['specialRatePercent', '113'],
  ['marginalRatePercent', '114'],
  ['incomeTaxWithheld', '116'],
  ['surtax', '117'],
  ['unionDues', '117א'],
  ['payrollTax', '120'],
  ['payrollTaxExemptPayments', '121'],
  ['nationalInsuranceExemptPayments', '123'],
  ['nationalInsurance', '124'],
  ['healthInsurance', '125'],
  ['nationalInsuranceIncome', '126'],
  ['aboveCeilingExemptPayments', '127'],
  ['employerNationalInsurance', '133א'],
  ['priorYearsDifferences', '133ב'],
  ['priorYearsDifferencesYear', '133ג'],
  ['additionalWages', '134'],
];

/** Fields 26–38 and 40א make up field 39 (total salary and payments). */
const TOTAL_PARTS: (keyof Form126EmployeeAmounts)[] = [
  'regularPayments',
  'carBenefit',
  'expenseReimbursement',
  'overtime',
  'disabilityInsuranceExcess',
  'pensionExcess',
  'trainingFundExcess',
  'specialRatePayments',
  'sabbaticalAdvance',
  'industrialShiftReducedTax',
  'industrialShiftRegularTax',
  'exemptPayments',
  'taxedSeveranceContribution',
];

/** Field 39 of an employee: the sum of fields 26–38 and 40א, whole shekels. */
export function form126EmployeeTotal(amounts: Form126EmployeeAmounts): number {
  return TOTAL_PARTS.reduce((total, key) => total + Math.round(amounts[key] ?? 0), 0);
}

const whole = (value: number | undefined) => Math.round(value ?? 0);

/** Field 40ב of an employee, whole shekels: as given, or fields 27, 30, 32 and 33. */
export function form126Allowances(amounts: Form126EmployeeAmounts): number {
  return amounts.allowances === undefined
    ? whole(amounts.carBenefit) +
        whole(amounts.disabilityInsuranceExcess) +
        whole(amounts.pensionExcess) +
        whole(amounts.trainingFundExcess)
    : whole(amounts.allowances);
}

const ymd = (value: IsoDate | undefined) => (value ? value.replaceAll('-', '') : undefined);
/** 1 yes, 2 no. */
const yesNo = (value: boolean | undefined) => (value ? 1 : 2);
const zip5 = (value: string | undefined) =>
  value ? value.replace(/\D/g, '').slice(0, 5) : undefined;
const digitsOnly = (value: string | undefined) => (value ? value.replace(/\D/g, '') : undefined);

/**
 * House number: four digits on the right and the entrance letter, or a space, on the left (` 0012`,
 * `א0012`). Of a range such as `12-14` only the first number fits; blank when there is none.
 */
function houseNumber(value: string | undefined): string | undefined {
  const match = /^(\d{1,4})(?!\d)\s*(?:([א-תA-Za-z])(?![א-תA-Za-z]))?/.exec(value?.trim() ?? '');
  return match ? `${match[2] ?? ' '}${match[1].padStart(4, '0')}` : undefined;
}

/** The fields of one group of children (80ב–80ז, 80ח–80יב, 80יג–80יז), youngest first. */
function childFields(fields: readonly string[], counts: Form101ChildCounts | undefined) {
  const byAge = [
    counts?.bornInTaxYear,
    counts?.age1To2,
    counts?.age3,
    counts?.age4To5,
    counts?.age6To17,
    counts?.age18,
  ];
  return Object.fromEntries(fields.map((field, index) => [field, byAge[index]]));
}

function monthsField(months: number[]): string {
  const sorted = [...months].sort((a, b) => a - b);
  return sorted.length === 12 ? 'N' : sorted.map(month => String(month).padStart(2, '0')).join('');
}

export function validateForm126(data: Form126Data): void {
  const v = new Validator('Form 126');
  if (!v.object(data, 'data')) v.done();
  v.year(data.taxYear, 'taxYear');
  v.integer(data.branchNumber, 'branchNumber', { required: false, max: 99 });
  const employer = data.employer;
  if (v.object(employer, 'employer')) {
    v.text(employer.name, 'employer.name');
    v.deductionFile(employer.deductionFileNumber, 'employer.deductionFileNumber');
    validateAddress(v, employer.address, 'employer.address');
    validateAddress(v, employer.mailingAddress, 'employer.mailingAddress');
    v.digits(digitsOnly(employer.phone), 'employer.phone', { min: 9, max: 9 }, { required: false });
    v.digits(digitsOnly(employer.fax), 'employer.fax', { min: 9, max: 9 }, { required: false });
    v.digits(employer.poBox, 'employer.poBox', { min: 1, max: 5 }, { required: false });
    v.digits(
      employer.incomeTaxFileNumber,
      'employer.incomeTaxFileNumber',
      { min: 9, max: 9 },
      { required: false },
    );
    v.digits(
      employer.nationalInsuranceFileNumber,
      'employer.nationalInsuranceFileNumber',
      { min: 1, max: 11 },
      { required: false },
    );
    v.digits(employer.plantNumber, 'employer.plantNumber', { min: 1, max: 5 }, { required: false });
    v.digits(
      digitsOnly(employer.preparerPhone),
      'employer.preparerPhone',
      { min: 9, max: 10 },
      { required: false },
    );
    v.text(employer.email, 'employer.email', { required: false, max: 50 });
  }
  if (!Array.isArray(data.employees) || data.employees.length === 0) {
    v.add('employees', 'must list at least one employee');
  } else {
    const seen = new Set<string>();
    for (const [i, employee] of data.employees.entries()) {
      const path = `employees[${i}]`;
      if (employee.foreignWorker && /^0*$/.test(employee.id)) {
        v.text(employee.foreignWorker.passportNumber, `${path}.foreignWorker.passportNumber`, {
          max: 13,
        });
        v.text(employee.foreignWorker.countryCode, `${path}.foreignWorker.countryCode`, { max: 3 });
      } else {
        v.israeliId(employee.id, `${path}.id`);
      }
      v.text(employee.lastName, `${path}.lastName`);
      v.text(employee.firstName, `${path}.firstName`);
      v.oneOf(employee.gender, `${path}.gender`, ['male', 'female']);
      v.oneOf(employee.maritalStatus, `${path}.maritalStatus`, Object.keys(MARITAL_CODES));
      v.date(employee.birthDate, `${path}.birthDate`);
      v.date(employee.startDate, `${path}.startDate`, { required: false });
      v.date(employee.maritalStatusChangeDate, `${path}.maritalStatusChangeDate`, {
        required: false,
      });
      if (employee.spouse?.id) v.israeliId(employee.spouse.id, `${path}.spouse.id`);
      v.date(employee.spouse?.birthDate, `${path}.spouse.birthDate`, { required: false });
      if (typeof employee.jobType !== 'string' || !/^\d{2}$/.test(employee.jobType)) {
        v.add(`${path}.jobType`, 'must be a 2-digit job type code such as "01"');
      }
      if (!Array.isArray(employee.monthsWorked) || employee.monthsWorked.length === 0) {
        v.add(`${path}.monthsWorked`, 'must list at least one month (1-12)');
      } else {
        for (const [j, month] of employee.monthsWorked.entries())
          v.integer(month, `${path}.monthsWorked[${j}]`, { min: 1, max: 12 });
        if (new Set(employee.monthsWorked).size !== employee.monthsWorked.length) {
          v.add(`${path}.monthsWorked`, 'has a month twice');
        }
      }
      v.digits(
        employee.employeeNumber,
        `${path}.employeeNumber`,
        { min: 1, max: 9 },
        { required: false },
      );
      const key = `${employee.id}/${employee.jobType}`;
      if (employee.jobType !== '05' && employee.jobType !== '65' && seen.has(key)) {
        v.add(path, `employee ${employee.id} appears twice with job type ${employee.jobType}`);
      }
      seen.add(key);
      if (v.object(employee.amounts, `${path}.amounts`)) {
        for (const [name] of AMOUNT_FIELDS) {
          v.amount(employee.amounts[name], `${path}.amounts.${name}`, {
            allowNegative: name !== 'pensionFundsCount' && name !== 'priorYearsDifferencesYear',
          });
        }
        v.amount(employee.amounts.allowances, `${path}.amounts.allowances`, {
          allowNegative: true,
        });
        v.amount(employee.amounts.creditPoints, `${path}.amounts.creditPoints`);
      }
    }
  }
  if (Array.isArray(data.months)) {
    const months = new Set<number>();
    for (const [i, month] of data.months.entries()) {
      v.integer(month.month, `months[${i}].month`, { min: 1, max: 16 });
      if (months.has(month.month))
        v.add(`months[${i}].month`, `month ${month.month} appears twice`);
      months.add(month.month);
      v.integer(month.employees, `months[${i}].employees`);
      for (const key of ['totalWages', 'taxWithheld', 'nationalInsuranceAndHealth'] as const) {
        v.amount(month[key], `months[${i}].${key}`, { required: true, allowNegative: true });
      }
    }
    const missing = Array.from({ length: 12 }, (_, i) => i + 1).filter(month => !months.has(month));
    if (missing.length > 0)
      v.add(
        'months',
        `the file needs a record for every month 1-12; missing ${missing.join(', ')}`,
      );
  } else {
    v.add('months', 'is required (one entry per month 1-12)');
  }
  v.done();
}

function header(data: Form126Data, recordType: number, id?: string): FieldValues {
  return {
    '1': data.employer.deductionFileNumber,
    '2': data.branchNumber ?? 0,
    '3': recordType,
    '4': data.taxYear,
    '5': id,
  };
}

function employeeRecord(data: Form126Data, e: Form126Employee): string {
  const a = e.amounts;
  const values: FieldValues = {
    ...header(data, 20, e.id.padStart(9, '0')),
    '6': e.foreignWorker?.countryCode,
    '7': e.foreignWorker?.passportNumber,
    '8': e.foreignWorker ? (e.foreignWorker.kind === 'palestinian' ? 2 : 1) : 0,
    '9': e.lastName,
    '10': e.firstName,
    '11': e.address?.street,
    '12': e.address?.city,
    '13': zip5(e.address?.zipCode),
    '14': e.gender === 'male' ? 1 : 2,
    '15': MARITAL_CODES[e.maritalStatus],
    '16': ymd(e.maritalStatusChangeDate ?? `${data.taxYear}-01-01`),
    '17': MARITAL_CODES[e.previousMaritalStatus ?? e.maritalStatus],
    '18': ymd(e.birthDate),
    '19': e.spouse?.id,
    '20': e.spouse?.firstName,
    '21': ymd(e.spouse?.birthDate),
    '22': e.jobType,
    '23': ymd(e.startDate),
    '24': monthsField(e.monthsWorked),
    '25': e.monthsWorked.length,
    '39': form126EmployeeTotal(a),
    '40ב': form126Allowances(a),
    '52': yesNo(e.creditFlags?.resident),
    '53': yesNo(e.creditFlags?.womanHalfPoint),
    '56': yesNo(e.creditFlags?.spouseHasIncome),
    '63': yesNo(e.creditFlags?.singleParentFamily),
    '64': yesNo(e.creditFlags?.childMaintenance),
    '65': yesNo(e.creditFlags?.alimony),
    '66': yesNo(e.creditFlags?.youngSpouse),
    '69': yesNo(e.creditFlags?.academicDegree),
    '71': e.jointHousehold === false ? 1 : 2,
    '72': yesNo(e.creditFlags?.disabledRelative),
    '77': a.creditPoints === undefined ? undefined : Math.round(a.creditPoints * 100),
    // The layout does not say what the tax units (יחידות מס) are; accepted files hold 300.
    '79': 300,
    ...childFields(
      ['80ב', '80ג', '80ד', '80ה', '80ו', '80ז'],
      e.children?.marriedWomanOrAllowanceRecipient,
    ),
    ...childFields(['80ח', '80ט', '80י', '80יא', '80יב'], e.children?.otherParent),
    ...childFields(['80יג', '80יד', '80טו', '80טז', '80יז'], e.children?.soleParent),
    '112ד': e.employeeNumber,
    '115':
      e.taxCoordination === 'yes'
        ? 1
        : e.taxCoordination === 'no'
          ? 2
          : e.taxCoordination === 'assessing-officer'
            ? 3
            : undefined,
    '117ג': yesNo(e.kibbutzMember),
    '122ד': yesNo(e.foreignWorker?.workPermit),
    '122ה': e.form101
      ? { electronic: 1, manual: 2, 'not-filled': 3, 'not-required': 4 }[e.form101]
      : undefined,
    '130': e.nationalInsuranceEmployerType
      ? { main: 1, secondary: 2, mixed: 3 }[e.nationalInsuranceEmployerType]
      : undefined,
    '131': e.controllingShareholderMonths
      ? `${String(e.controllingShareholderMonths.from).padStart(2, '0')}${String(e.controllingShareholderMonths.to).padStart(2, '0')}`
      : undefined,
    '133א1': data.employer.nationalInsuranceFileNumber,
    '143': data.employer.plantNumber,
  };
  for (const [name, field] of AMOUNT_FIELDS) {
    if (a[name] !== undefined) values[field] = a[name];
  }
  return writeRecord(RECORD_20, values);
}

/** Totals the file writes in records 30 and 40, whole shekels. */
export interface Form126Totals {
  employeeRecords: number;
  employees: number;
  regularPayments: number;
  totalSalary: number;
  allowances: number;
  incomeTaxWithheld: number;
  nationalInsurance: number;
  healthInsurance: number;
  nationalInsuranceIncome: number;
  form102Wages: number;
  form102TaxWithheld: number;
  form102NationalInsuranceAndHealth: number;
}

/** Each amount is rounded before it is added, so that a total is the sum of the records it totals. */
export function form126Totals(data: Form126Data): Form126Totals {
  const total = (key: keyof Form126EmployeeAmounts) =>
    data.employees.reduce((s, e) => s + whole(e.amounts[key]), 0);
  const totalOfMonths = (key: 'totalWages' | 'taxWithheld' | 'nationalInsuranceAndHealth') =>
    data.months.reduce((s, month) => s + whole(month[key]), 0);
  return {
    employeeRecords: data.employees.length,
    employees: new Set(data.employees.map(e => e.id)).size,
    regularPayments: total('regularPayments'),
    totalSalary: data.employees.reduce((s, e) => s + form126EmployeeTotal(e.amounts), 0),
    allowances: data.employees.reduce((s, e) => s + form126Allowances(e.amounts), 0),
    incomeTaxWithheld: total('incomeTaxWithheld'),
    nationalInsurance: total('nationalInsurance'),
    healthInsurance: total('healthInsurance'),
    nationalInsuranceIncome: total('nationalInsuranceIncome'),
    form102Wages: totalOfMonths('totalWages'),
    form102TaxWithheld: totalOfMonths('taxWithheld'),
    form102NationalInsuranceAndHealth: totalOfMonths('nationalInsuranceAndHealth'),
  };
}

/**
 * Generates the Form 126 annual employer report file (records 10, 20…, 30, 40, 50…), each record
 * 964 characters plus CR LF. Returns text with the Hebrew already in visual order; encode it with
 * `encodeReportFile` (code page 862) before uploading.
 *
 * Amounts are written in whole shekels. The README lists what is taken from an accepted file rather
 * than from the specification.
 */
export function generateForm126File(data: Form126Data): string {
  validateForm126(data);
  for (const layout of [RECORD_10, RECORD_20, RECORD_30, RECORD_40, RECORD_50])
    checkLayout(layout, DATA_LENGTH);
  const employer = data.employer;
  const mailingAddress = employer.mailingAddress ?? employer.address;
  const totals = form126Totals(data);
  const sorted = [...data.employees].sort((a, b) =>
    a.id.padStart(9, '0') === b.id.padStart(9, '0')
      ? a.jobType.localeCompare(b.jobType)
      : a.id.padStart(9, '0').localeCompare(b.id.padStart(9, '0')),
  );
  const months = [...data.months].sort((a, b) => a.month - b.month);
  const sumField = (key: keyof Form126EmployeeAmounts) =>
    data.employees.reduce((s, e) => s + whole(e.amounts[key]), 0);

  try {
    const records: string[] = [];
    records.push(
      writeRecord(RECORD_10, {
        ...header(data, 10),
        '6': data.branchNumber ? 1 : 0,
        '7': totals.employees,
        '9': employer.name,
        '11': digitsOnly(employer.phone),
        '12': employer.eilatFreeTradeZone ? '1' : '0',
        '13':
          employer.employerTaxStatus === 'liable'
            ? 2
            : employer.employerTaxStatus === 'exempt'
              ? 1
              : undefined,
        '14': employer.address?.street,
        '15': houseNumber(employer.address?.houseNumber),
        '16': employer.address?.city,
        '17': zip5(employer.address?.zipCode),
        '18': mailingAddress?.street,
        '19': houseNumber(mailingAddress?.houseNumber),
        '20': mailingAddress?.city,
        '21': zip5(mailingAddress?.zipCode),
        '22': employer.poBox,
        '23': digitsOnly(employer.fax),
        '23א': data.nationalInsuranceReport?.period,
        '23ב': data.nationalInsuranceReport?.reportingContract,
        '23ד': employer.nationalInsuranceFileNumber,
        '25': employer.plantNumber,
      }),
    );
    for (const employee of sorted) records.push(employeeRecord(data, employee));
    const recordCount = 1 + sorted.length + 2 + months.length;
    records.push(
      writeRecord(RECORD_30, {
        ...header(data, 30),
        '7': sumField('regularPayments'),
        '8': sumField('industrialShiftReducedTax'),
        '9':
          sumField('disabilityInsuranceExcess') +
          sumField('pensionExcess') +
          sumField('trainingFundExcess'),
        '10': sumField('exemptPayments'),
        '11': sumField('exemptPayments') + sumField('exemptSection9_5'),
        '12': totals.totalSalary,
        '13': totals.incomeTaxWithheld,
        '14': sorted.length,
        '15': totals.nationalInsuranceIncome,
        '16': sumField('nationalInsuranceExemptPayments'),
        '17': sumField('aboveCeilingExemptPayments'),
        '18': sumField('priorYearsDifferences'),
        '19': sumField('additionalWages'),
        '20': totals.nationalInsurance,
        '21': totals.healthInsurance,
        '22': 44,
        '23': 'בדיקה',
        '24א': recordCount,
        '24א2': employer.nationalInsuranceFileNumber,
        '25': employer.plantNumber,
      }),
    );
    const employerTax = months.reduce((s, month) => s + whole(month.employerTax), 0);
    records.push(
      writeRecord(RECORD_40, {
        ...header(data, 40),
        '8': employer.supplementaryReport ? 1 : 2,
        '9': employer.incomeTaxFileNumber,
        '10': employer.legalStatus
          ? { company: 1, individual: 2, partnership: 3, association: 4, 'public-authority': 5 }[
              employer.legalStatus
            ]
          : undefined,
        '11': totals.form102Wages,
        '12': totals.form102NationalInsuranceAndHealth,
        '14': sumField('nationalInsuranceExemptPayments'),
        '15': sumField('aboveCeilingExemptPayments'),
        '17': totals.totalSalary,
        '19': totals.form102Wages,
        '21': employerTax,
        '22': totals.form102TaxWithheld,
        '24': totals.incomeTaxWithheld,
        '27': totals.allowances,
        '29': employer.email,
        '30': totals.employees,
        '30א': totals.incomeTaxWithheld,
        '30ב': totals.form102Wages,
        '30ד': totals.totalSalary - totals.form102Wages,
        '30ז': totals.form102NationalInsuranceAndHealth,
        '30ח': totals.nationalInsurance + totals.healthInsurance,
        '30ט': totals.form102TaxWithheld + employerTax,
        '30יא': digitsOnly(employer.preparerPhone),
        '30יא2': employer.nationalInsuranceFileNumber,
        '30יא3': sumField('recuperationReduction'),
        '30יא4': sumField('employerRecuperationShare'),
        '31': employer.plantNumber,
      }),
    );
    for (const month of months) {
      const wages = Math.round(month.totalWages);
      const tax = Math.round(month.taxWithheld);
      const monthEmployerTax = Math.round(month.employerTax ?? 0);
      records.push(
        writeRecord(RECORD_50, {
          ...header(data, 50),
          '6': month.month,
          '7': month.employees,
          '8': wages,
          '9': tax,
          '10': monthEmployerTax,
          '11': tax + monthEmployerTax,
          '13': tax,
          '14': Math.round(month.nationalInsuranceAndHealth),
          '15': wages,
          '22': month.managersBonusWages,
          '23': month.managersBonusTax,
          '25א': employer.nationalInsuranceFileNumber,
          '26': employer.plantNumber,
        }),
      );
    }
    for (const record of records) {
      if (record.length !== DATA_LENGTH)
        throw new FixedWidthError(`record of length ${record.length}`);
    }
    return records.map(record => record + CRLF).join('');
  } catch (error) {
    if (error instanceof FixedWidthError) {
      throw new PayrollFormValidationError('Form 126', [{ path: 'file', message: error.message }]);
    }
    throw error;
  }
}
