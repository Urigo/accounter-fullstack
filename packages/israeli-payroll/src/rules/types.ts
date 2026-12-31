import type { YearMonth } from '../dates.js';
import type { SourceKey } from './sources.js';

export type { YearMonth };

/** How well a value is established. */
export type RuleStatus =
  /** Read in an official document (Tax Authority booklet, BTL circular, law text). */
  | 'official'
  /** Kol Zchut, a payroll vendor, a law firm or the press. */
  | 'secondary'
  /** Computed from official values; the formula is in the note. */
  | 'derived'
  /** Observed in the output of payroll software, not published. */
  | 'observed';

/** A monthly income-tax bracket. `upTo` is the inclusive top of the bracket; null = no top. */
export interface TaxBracket {
  upTo: number | null;
  /** Percent, e.g. 10 for 10%. */
  ratePct: number;
}

/** Employee and employer rates of one Bituach Leumi category, in percent. */
export interface BlRateSet {
  employee: { reducedNi: number; reducedHealth: number; fullNi: number; fullHealth: number };
  employer: { reduced: number; full: number };
}

/**
 * Bituach Leumi categories. The circulars publish a row for each; Form 102 groups them into column 1
 * (`regular`), column 2 (`controllingShareholder`) and column 3 (everything else).
 */
export type BlCategory =
  /** Age 18 to retirement age. */
  | 'regular'
  /** Controlling shareholder of a "חברת מעטים", age 18 to retirement age. */
  | 'controllingShareholder'
  /** A woman between her retirement age and 67 who does not receive an old-age pension. */
  | 'womanRetirementTo67'
  /** Age 67 to 70 (or a woman's retirement age to 70), not receiving an old-age pension. */
  | 'retirementTo70'
  /** Controlling shareholder between retirement age and 70, not receiving an old-age pension. */
  | 'controllingShareholderRetirementTo70'
  /** Receiving an old-age pension, or 70 and over. No employee NI or health on wages. */
  | 'oldAgePensioner'
  | 'oldAgePensionerControllingShareholder'
  /** Under 18. No employee NI or health. */
  | 'under18'
  | 'under18ControllingShareholder';

export interface BlPeriod {
  /** First month the period applies to. */
  from: YearMonth;
  /** "מדרגת גביה מופחתת": the reduced band, per month. */
  reducedThreshold: number;
  /** Maximum insurable income per month. */
  maxInsurable: number;
  rates: Record<BlCategory, BlRateSet>;
  sources: SourceKey[];
  status: RuleStatus;
}

export interface DatedAmount {
  from: YearMonth;
  amount: number;
  note?: string;
}

export interface MinimumWagePeriod {
  from: YearMonth;
  monthly: number;
  /** For a 42-hour week (182 hours a month). */
  hourly: number;
  dailySixDayWeek: number;
  dailyFiveDayWeek: number;
  sources: SourceKey[];
}

/** Parent credit points by the child's age in the tax year (0 = the birth year). */
export interface ChildPointsByAge {
  0: number;
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
  /** Ages 6-12. */
  '6-12': number;
  /** Ages 13-17. */
  '13-17': number;
  18: number;
}

export interface CreditPointRules {
  /** Monthly value of one credit point, in shekels. */
  pointValueMonthly: number;
  /** Resident base: 2 (section 34) + 0.25 (section 36). */
  residentBase: number;
  /** Extra for a woman (section 36א). */
  womanExtra: number;
  /** Mother, or the parent the child lives with (sections 40(ב)(1), 66(ג)(4)). */
  motherByAge: ChildPointsByAge;
  /** Father, or the parent the child does not live with (sections 40(ב)(1א), 66(ג)(5)). */
  fatherByAge: ChildPointsByAge;
  /** Section 45: per child with a disability. */
  disabledChild: number;
  /** Single parent extra point (section 40(ב)). */
  singleParentExtra: number;
  sources: SourceKey[];
  status: RuleStatus;
}

export interface IncomeTaxRules {
  /** The brackets the law sets for the year. */
  monthlyBrackets: TaxBracket[];
  /**
   * Brackets payroll software kept using before a retroactive change was enacted. The cumulative
   * method refunds the difference in the first month on the new brackets.
   */
  payrollTransition?: { until: YearMonth; monthlyBrackets: TaxBracket[]; note: string };
  /** Surtax (מס יסף, section 121ב). */
  surtax: { ratePct: number; annualThreshold: number };
  sources: SourceKey[];
  status: RuleStatus;
}

export interface PensionTaxRules {
  /** Section 45א: credit rate. */
  creditRatePct: number;
  /** Section 45א: deposits count up to this share of the insured income. */
  creditMaxDepositPct: number;
  /** Section 47(א)(1)(1) "הכנסה מזכה" for work income, per month. */
  insuredIncomeCapMonthly: number;
  /**
   * Section 3(ה3): employer benefit (תגמולים) + disability deposits are exempt up to this share of
   * the salary, with the salary capped at `employerSalaryCapMonthly` (2.5 × the average wage).
   */
  employerExemptPct: number;
  employerSalaryCapMonthly: number;
  /** Section 3(ה3)(1א): annual ceiling of exempt severance deposits. */
  severanceCeilingAnnual: number;
  /** Section 3(ה): training fund employer deposits exempt up to this share of the salary. */
  trainingFundExemptPct: number;
  /** Training fund salary cap per month (188,544 a year). */
  trainingFundSalaryCapMonthly: number;
  sources: SourceKey[];
  status: RuleStatus;
}

export interface YearRules {
  year: number;
  incomeTax: IncomeTaxRules;
  creditPoints: CreditPointRules;
  pensionTax: PensionTaxRules;
  bituachLeumi: BlPeriod[];
  /** BTL regulation 5: additional payments of at least this amount are spread over 12 months. */
  additionalPaymentSpreadThreshold: DatedAmount[];
  averageWage: {
    /** BTL section 2, for contributions. */
    btlContributions: number;
    /** BTL section 2, for benefits. */
    btlBenefits: number;
    /** What the Tax Authority uses for 3(ה3). */
    incomeTax: number;
    sources: SourceKey[];
  };
  minimumWage: MinimumWagePeriod[];
  /** Private-sector convalescence daily rate, by month it starts applying. */
  convalescenceDailyRate: DatedAmount[];
  benefits: {
    mobilePhoneMonthly: number;
    /** Car usage value: share of the list price per month (cars registered from 2010). */
    carValuePct: number;
    carPriceCap: number | null;
    carReduction: { hybrid: number | null; plugIn: number | null; electric: number | null } | null;
    sources: SourceKey[];
  };
  notes?: string[];
}
