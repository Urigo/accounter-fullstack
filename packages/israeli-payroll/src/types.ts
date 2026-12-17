import type { BlMonthRecord, SpreadingMethod } from './bituach-leumi/spreading.js';
import type { Form101Facts } from './credit-points/compute.js';
import type { IsoDate, YearMonth } from './dates.js';
import type { ExcessMethod, ExcessState } from './funds/excess.js';
import type { MoneyRounding } from './money.js';
import type { PayItemFlags } from './pay-items.js';
import type { GetRulesOptions } from './rules/index.js';
import type { BlCategory } from './rules/types.js';

export interface Employee {
  id: string;
  /** For reports only; never needed for the calculation. */
  name?: string;
  /** National ID, for Forms 106 / 126 only. */
  nationalId?: string;
  gender?: 'male' | 'female';
  /** Needed for the under-18 and retirement-age rules. */
  birthDate?: IsoDate;
  startDate: IsoDate;
  endDate?: IsoDate | null;
  /** בעל שליטה בחברת מעטים: own Bituach Leumi rates and Form 102 column. */
  controllingShareholder?: boolean;
  /** Receives an old-age pension (employee pays no NI or health on wages). */
  receivesOldAgePension?: boolean;
  /** Job percentage, for the minimum-wage test. Default 100. */
  jobPercentage?: number;
  payBasis?: 'monthly' | 'hourly' | 'daily';
  /** For hourly / daily workers: the rate, for the minimum-wage test. */
  rate?: number;
  workDaysPerWeek?: 5 | 6;
  /** Passed through to the bank-transfer list. */
  bankAccount?: { bankCode: string; branchCode: string; accountNumber: string };
}

export interface PayItem {
  /** A code from `PAY_ITEM_CATALOG`, or any other code (taxable, insurable, paid by default). */
  code: string;
  amount: number;
  label?: string;
  quantity?: number;
  rate?: number;
  /** Override the catalog flags for this item. */
  flags?: Partial<PayItemFlags>;
  /**
   * Wage differences: the months they belong to, for Bituach Leumi. They are attributed to those
   * months in equal shares instead of being spread under regulation 5.
   */
  relatesTo?: YearMonth[];
}

export interface BenefitInKind {
  /** A code from `BENEFIT_CATALOG` or any other. */
  code: string;
  value: number;
  label?: string;
  /** Default true. */
  insurable?: boolean;
}

/** Fund terms, rates in percent of the fund wage. */
export interface FundTerms {
  fundId?: string;
  employeePct: number;
  employerPct: number;
  /** Pension only: severance component (פיצויים). */
  severancePct?: number;
  /** Pension only: employer disability insurance (אובדן כושר עבודה), part of the 3(ה3) test. */
  disabilityPct?: number;
  /** Deposits are calculated on the wage up to this amount. */
  wageCap?: number | null;
  /** Use this wage instead of the pensionable (or training-fund) pay items. */
  wage?: number;
  /** Section 14 arrangement (pension). */
  section14?: boolean;
}

export type TaxCoordination =
  /** The main employer coordinates: the other salary joins the base and its tax is credited. */
  | { kind: 'combined'; otherEmployerTaxableIncome: number; otherEmployerTaxWithheld: number }
  /** A coordination certificate sets a fixed rate for this job. */
  | { kind: 'fixedRate'; ratePct: number }
  /** A secondary job, or no Form 101: the maximum rate (47%, regulation 5(א)). */
  | { kind: 'maximumRate' };

export interface PayslipOptions {
  /** Default `cumulative`. */
  taxMethod?: 'cumulative' | 'monthly';
  /** Default `shekel` (what payroll software prints). */
  rounding?: MoneyRounding;
  /**
   * With Form 101 facts: apply this month whatever makes the year's points equal the entitlement
   * (a late claim becomes a one-month catch-up). Default true.
   */
  creditPointsCatchUp?: boolean;
  /** Global overtime counts as pensionable (when the contract says so). Default false. */
  globalOvertimePensionable?: boolean;
  /** Training fund employer deposits above the exempt ceiling. Default `cumulative`. */
  trainingFundExcess?: ExcessMethod;
  /** Employer pension + disability above the 3(ה3) ceiling. Default `cumulative`. */
  employerPensionExcess?: ExcessMethod;
  /** Severance deposits above the 3(ה3) ceiling. Default `cumulative`. */
  severanceExcess?: ExcessMethod;
  /** Taxable deposit excesses are also insurable. Default true. */
  excessInsurable?: boolean;
  /** How Bituach Leumi spreads additional payments. Default `regulation5`. */
  blSpreading?: SpreadingMethod;
  /**
   * Prorate the reduced band by calendar days in a partial month (a joiner or a leaver). Default
   * false: the full band applies, as payroll software reports it on Form 102.
   */
  prorateReducedBandInPartialMonth?: boolean;
  /** Keep the reduced band for the employer's share when another employer applies it. Default true. */
  employerKeepsReducedBand?: boolean;
  /** When an age-based Bituach Leumi rule starts. Default `birthdayMonth`. */
  ageTransition?: 'birthdayMonth' | 'monthAfter';
  /** Rules selection (payroll transition, fallback year, custom years). */
  rules?: GetRulesOptions;
}

export interface PayslipInput {
  employee: Employee;
  month: YearMonth;
  payItems: PayItem[];
  benefits?: BenefitInKind[];
  /** Credit points to apply this month. Overrides `form101`. */
  creditPoints?: number;
  /** Form 101 facts: credit points are derived from them. */
  form101?: Form101Facts;
  /** Section 11 eligible town: percentage credit up to an annual income ceiling. */
  eligibleTown?: { ratePct: number; annualIncomeCeiling: number };
  funds?: { pension?: FundTerms | null; trainingFund?: FundTerms | null };
  taxCoordination?: TaxCoordination;
  bituachLeumi?: {
    /** The employee's other (main) employer applies the reduced band. */
    noReducedBand?: boolean;
    /** Earlier months for spreading additional payments; defaults to the state carried in `ytd`. */
    priorMonths?: BlMonthRecord[];
  };
  voluntaryDeductions?: Array<{ code: string; amount: number; label?: string }>;
  /** Values that replace the computed ones, e.g. to follow a figure from another system. */
  overrides?: {
    trainingFundBenefit?: number;
    employerPensionBenefit?: number;
    severanceBenefit?: number;
    incomeTax?: number;
  };
  /** The state of the tax year before this month. A state of another year starts a new year. */
  ytd?: YtdState;
  options?: PayslipOptions;
}

export interface PayslipLine {
  code: string;
  label: string;
  amount: number;
  quantity?: number;
  rate?: number;
}

export interface PayrollWarning {
  code: string;
  message: string;
}

/** Year-to-date state, carried from month to month. */
export interface YtdState {
  taxYear: number;
  lastMonth: YearMonth | null;
  /** Payslips in the year. */
  payslips: number;
  gross: number;
  /** Printed taxable income. */
  taxableIncome: number;
  insurableIncome: number;
  reserveDutyPay: number;
  coordinationIncome: number;
  coordinationTax: number;
  /** Income tax withheld (including surtax). */
  incomeTax: number;
  /** Credit-point credit, unrounded. */
  personalCredit: number;
  creditPointsApplied: number;
  pensionEmployee: number;
  pensionEmployer: number;
  severance: number;
  disability: number;
  pensionableWage: number;
  trainingFundEmployee: number;
  trainingFundEmployer: number;
  trainingFundWage: number;
  nationalInsurance: number;
  health: number;
  employerNationalInsurance: number;
  excess: { trainingFund: ExcessState; employerPension: ExcessState; severance: ExcessState };
  /** The last 11 months reported to Bituach Leumi (kept across tax years), for spreading. */
  blRecentMonths: BlMonthRecord[];
}

export interface PayslipResult {
  employeeId: string;
  month: YearMonth;
  rulesVersion: string;
  /** Set when the month's year has no rules and the latest year's were used. */
  rulesFallbackFromYear?: number;
  earnings: PayslipLine[];
  benefits: PayslipLine[];
  deductions: PayslipLine[];
  employerContributions: PayslipLine[];
  /** Paid pay items, reimbursements excluded. */
  gross: number;
  /** Printed taxable income (reserve-duty pay excluded). */
  taxableIncome: number;
  insurableIncome: number;
  reserveDutyPay: number;
  pensionableWage: number;
  trainingFundWage: number;
  imputed: { benefits: number; trainingFund: number; employerPension: number; severance: number };
  creditPoints: { points: number; value: number; entitlement?: number };
  incomeTax: {
    amount: number;
    method: 'cumulative' | 'monthly' | 'fixedRate' | 'maximumRate' | 'override';
    monthsCounted: number;
    ytdTax: number;
    beforeCredits: number;
    personalCredit: number;
    pensionCredit: number;
    otherCredits: number;
    surtax: number;
    marginalRate: number;
  };
  bituachLeumi: {
    category: BlCategory;
    form102Column: 1 | 2 | 3;
    employeeReducedThreshold: number;
    employerReducedThreshold: number;
    /** Insurable income attributed to this month (after spreading). */
    insurableThisMonth: number;
    nationalInsurance: number;
    health: number;
    employer: number;
    /** Additional payments attributed to earlier months. */
    attributions: Array<{ month: YearMonth; amount: number }>;
    /** Unrounded employee + employer contributions on those attributions (included above). */
    earlierMonthsContributions: number;
    /**
     * Insurable income of the month without additional payments: what Form 102 reports under
     * report code 01. Absent on payslips computed before it was added.
     */
    insurableRegular?: number;
    /**
     * Additional payments paid this month (convalescence pay, bonuses, wage differences), in full:
     * Form 102 reports them separately, under report code 03. Absent on older payslips.
     */
    additionalPayments?: number;
    /** The part of those payments in the employee's reduced band, this month's and earlier months'. */
    additionalReducedBandWages?: number;
    /** Unrounded employee + employer contributions on those payments (included above). */
    additionalContributions?: number;
    /** The health insurance part of those contributions, unrounded. */
    additionalHealth?: number;
  };
  pension: {
    wage: number;
    employee: number;
    employer: number;
    severance: number;
    disability: number;
    fundId?: string;
  };
  trainingFund: { wage: number; employee: number; employer: number; fundId?: string };
  voluntaryDeductions: number;
  reimbursements: number;
  /** Income tax, NI, health, employee pension and training fund. */
  mandatoryDeductions: number;
  netSalary: number;
  netToPay: number;
  employerCost: number;
  warnings: PayrollWarning[];
  /** The state after this month. */
  ytd: YtdState;
}
