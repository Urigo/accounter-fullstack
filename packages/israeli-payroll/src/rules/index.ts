import { assertYearMonth, monthOf, yearOf } from '../dates.js';
import { PayrollRulesError } from '../errors.js';
import { SOURCES, type SourceKey } from './sources.js';
import type {
  BlCategory,
  BlRateSet,
  CreditPointRules,
  DatedAmount,
  MinimumWagePeriod,
  TaxBracket,
  YearMonth,
  YearRules,
} from './types.js';
import { RULES_2021 } from './years/y2021.js';
import { RULES_2022 } from './years/y2022.js';
import { RULES_2023 } from './years/y2023.js';
import { RULES_2024 } from './years/y2024.js';
import { RULES_2025 } from './years/y2025.js';
import { RULES_2026 } from './years/y2026.js';

/**
 * Version of the law data. Bump it whenever a parameter changes, so a stored payslip can say which
 * rules computed it. Format: `<latest tax year>.<release>`.
 */
export const RULES_VERSION = '2026.1';

export const YEAR_RULES: Readonly<Record<number, YearRules>> = {
  2021: RULES_2021,
  2022: RULES_2022,
  2023: RULES_2023,
  2024: RULES_2024,
  2025: RULES_2025,
  2026: RULES_2026,
};

export const SUPPORTED_YEARS = Object.keys(YEAR_RULES).map(Number);

/** A bracket with a fractional rate. */
export interface Bracket {
  upTo: number | null;
  rate: number;
}

/** Bituach Leumi rates as fractions. */
export interface BlRates {
  employeeNiReduced: number;
  employeeHealthReduced: number;
  employeeNiFull: number;
  employeeHealthFull: number;
  employerReduced: number;
  employerFull: number;
}

/** Everything the calculator needs for one month, rates as fractions. */
export interface MonthRules {
  month: YearMonth;
  year: number;
  /** Set when the year has no rules and the latest known year was used instead. */
  fallbackFromYear?: number;
  incomeTax: {
    /** The brackets payroll applies this month (the transition brackets if one applies). */
    monthlyBrackets: Bracket[];
    /** The brackets the law sets for the year. */
    legalMonthlyBrackets: Bracket[];
    transitional: boolean;
    creditPointValue: number;
    surtaxRate: number;
    surtaxAnnualThreshold: number;
  };
  creditPoints: CreditPointRules;
  pensionTax: {
    creditRate: number;
    creditMaxDepositRate: number;
    insuredIncomeCapMonthly: number;
    employerExemptRate: number;
    employerSalaryCapMonthly: number;
    severanceCeilingAnnual: number;
    trainingFundExemptRate: number;
    trainingFundSalaryCapMonthly: number;
  };
  bituachLeumi: {
    reducedThreshold: number;
    maxInsurable: number;
    rates: Record<BlCategory, BlRates>;
    /** Additional payments of at least this much are spread over 12 months (regulation 5). */
    spreadThreshold: number;
  };
  averageWage: YearRules['averageWage'];
  minimumWage: MinimumWagePeriod;
  convalescenceDailyRate: number;
  benefits: YearRules['benefits'];
  sources: SourceKey[];
}

export interface GetRulesOptions {
  /**
   * Apply a retroactive law's brackets from January instead of the brackets payroll software used
   * until the law passed (default false: follow payroll software).
   */
  ignorePayrollTransition?: boolean;
  /**
   * For a year without published rules, use the latest known year and mark the result with
   * `fallbackFromYear` (default false: throw).
   */
  allowFallbackToLatestYear?: boolean;
  /** Replace the built-in rules of a year, e.g. to add a year before this package is updated. */
  yearRules?: Record<number, YearRules>;
}

const pct = (x: number) => x / 100;
const toBrackets = (b: TaxBracket[]): Bracket[] =>
  b.map(x => ({ upTo: x.upTo, rate: pct(x.ratePct) }));

function toRates(r: BlRateSet): BlRates {
  return {
    employeeNiReduced: pct(r.employee.reducedNi),
    employeeHealthReduced: pct(r.employee.reducedHealth),
    employeeNiFull: pct(r.employee.fullNi),
    employeeHealthFull: pct(r.employee.fullHealth),
    employerReduced: pct(r.employer.reduced),
    employerFull: pct(r.employer.full),
  };
}

/** The latest entry whose `from` is not after `month`, else the first entry. */
export function pickDated<T extends { from: YearMonth }>(
  entries: readonly T[],
  month: YearMonth,
): T {
  const sorted = [...entries].sort((a, b) => a.from.localeCompare(b.from));
  let found = sorted[0];
  for (const e of sorted) if (e.from <= month) found = e;
  if (!found) throw new PayrollRulesError(`No dated entry for ${month}`);
  return found;
}

export function datedAmount(entries: readonly DatedAmount[], month: YearMonth): number {
  return pickDated(entries, month).amount;
}

/** The raw (percent-based, sourced) rules of a tax year. */
export function getYearRules(year: number, options: GetRulesOptions = {}): YearRules {
  const rules = options.yearRules?.[year] ?? YEAR_RULES[year];
  if (!rules) {
    throw new PayrollRulesError(
      `No payroll rules for tax year ${year}. Known years: ${[...SUPPORTED_YEARS, ...Object.keys(options.yearRules ?? {}).map(Number)].join(', ')}.`,
    );
  }
  return rules;
}

/** The rules that apply to one payroll month. */
export function getRules(month: YearMonth, options: GetRulesOptions = {}): MonthRules {
  assertYearMonth(month);
  let year = yearOf(month);
  let effectiveMonth = month;
  let fallbackFromYear: number | undefined;
  if (!options.yearRules?.[year] && !YEAR_RULES[year] && options.allowFallbackToLatestYear) {
    const latest = Math.max(
      ...SUPPORTED_YEARS,
      ...Object.keys(options.yearRules ?? {}).map(Number),
    );
    if (year > latest) {
      fallbackFromYear = latest;
      effectiveMonth = `${latest}-${String(monthOf(month)).padStart(2, '0')}`;
      year = latest;
    }
  }
  const y = getYearRules(year, options);
  const bl = pickDated(y.bituachLeumi, effectiveMonth);
  const transition = y.incomeTax.payrollTransition;
  const transitional =
    !!transition && !options.ignorePayrollTransition && effectiveMonth <= transition.until;
  const rates = {} as Record<BlCategory, BlRates>;
  for (const [k, v] of Object.entries(bl.rates) as [BlCategory, BlRateSet][]) rates[k] = toRates(v);

  const sources = new Set<SourceKey>([
    ...y.incomeTax.sources,
    ...y.creditPoints.sources,
    ...y.pensionTax.sources,
    ...bl.sources,
    ...y.averageWage.sources,
  ]);
  return {
    month,
    year: yearOf(month),
    ...(fallbackFromYear === undefined ? {} : { fallbackFromYear }),
    incomeTax: {
      monthlyBrackets: toBrackets(
        transitional ? transition!.monthlyBrackets : y.incomeTax.monthlyBrackets,
      ),
      legalMonthlyBrackets: toBrackets(y.incomeTax.monthlyBrackets),
      transitional,
      creditPointValue: y.creditPoints.pointValueMonthly,
      surtaxRate: pct(y.incomeTax.surtax.ratePct),
      surtaxAnnualThreshold: y.incomeTax.surtax.annualThreshold,
    },
    creditPoints: y.creditPoints,
    pensionTax: {
      creditRate: pct(y.pensionTax.creditRatePct),
      creditMaxDepositRate: pct(y.pensionTax.creditMaxDepositPct),
      insuredIncomeCapMonthly: y.pensionTax.insuredIncomeCapMonthly,
      employerExemptRate: pct(y.pensionTax.employerExemptPct),
      employerSalaryCapMonthly: y.pensionTax.employerSalaryCapMonthly,
      severanceCeilingAnnual: y.pensionTax.severanceCeilingAnnual,
      trainingFundExemptRate: pct(y.pensionTax.trainingFundExemptPct),
      trainingFundSalaryCapMonthly: y.pensionTax.trainingFundSalaryCapMonthly,
    },
    bituachLeumi: {
      reducedThreshold: bl.reducedThreshold,
      maxInsurable: bl.maxInsurable,
      rates,
      spreadThreshold: datedAmount(y.additionalPaymentSpreadThreshold, effectiveMonth),
    },
    averageWage: y.averageWage,
    minimumWage: pickDated(y.minimumWage, effectiveMonth),
    convalescenceDailyRate: datedAmount(y.convalescenceDailyRate, effectiveMonth),
    benefits: y.benefits,
    sources: [...sources],
  };
}

/** The URL and title of a source key. */
export function describeSource(key: SourceKey) {
  return SOURCES[key];
}
