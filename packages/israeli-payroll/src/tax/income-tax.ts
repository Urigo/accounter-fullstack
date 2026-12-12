import { roundMoney, type MoneyRounding } from '../money.js';
import type { MonthRules } from '../rules/index.js';
import { bracketTax, marginalRate, scaleBrackets } from './brackets.js';

export interface CumulativeTaxInput {
  rules: MonthRules;
  /** Months counted in the tax year (from January, or from the month employment started). */
  months: number;
  /** Taxable employment income of the year so far, this month included. */
  taxableIncome: number;
  /** Reserve-duty pay of the year so far: taxed, but not in the printed taxable income. */
  reserveDutyPay?: number;
  /** Tax coordination: the other employer's taxable salary and the tax it withheld, year to date. */
  coordinationIncome?: number;
  coordinationTax?: number;
  /**
   * Credit-point credit of the year so far, unrounded (points × point value, month by month). It is
   * rounded to the money unit before it comes off the tax, like the other credits.
   */
  personalCredit: number;
  /** Section 45א pension credit of the year so far. */
  pensionCredit: number;
  /** Other credits of the year so far, e.g. an eligible town (section 11). */
  otherCredits?: number;
  /** Tax withheld in the earlier months of the year. */
  taxWithheldBefore: number;
  rounding?: MoneyRounding;
}

export interface CumulativeTaxResult {
  /** The income the brackets apply to. */
  taxBase: number;
  beforeCredits: number;
  surtax: number;
  /** Year-to-date tax liability, rounded. */
  ytdTax: number;
  /** This month's withholding: the year-to-date liability less what was withheld before. */
  monthTax: number;
  marginalRate: number;
}

/** Surtax (מס יסף): 3% of the income above the annual threshold prorated to `months`. */
export function surtax(income: number, rules: MonthRules, months: number): number {
  const threshold = (rules.incomeTax.surtaxAnnualThreshold * months) / 12;
  return rules.incomeTax.surtaxRate * Math.max(0, income - threshold);
}

/**
 * The cumulative method (שיטה מצטברת): the year-to-date taxable income is taxed on the monthly
 * brackets times the months counted, less the year-to-date credits, plus surtax; the month's tax
 * is that liability less the tax already withheld. A negative result is a refund.
 */
export function cumulativeIncomeTax(input: CumulativeTaxInput): CumulativeTaxResult {
  const { rules, months } = input;
  const taxBase =
    input.taxableIncome + (input.reserveDutyPay ?? 0) + (input.coordinationIncome ?? 0);
  const brackets = scaleBrackets(rules.incomeTax.monthlyBrackets, months);
  const beforeCredits = bracketTax(taxBase, brackets);
  const extra = surtax(taxBase, rules, months);
  // The year-to-date credits are rounded as the payslip prints them before they come off the tax
  // (observed in payroll software: the printed credits are whole shekels and the tax follows them).
  const credit = (amount: number | undefined) => roundMoney(amount ?? 0, input.rounding);
  const raw =
    beforeCredits -
    credit(input.personalCredit) -
    credit(input.pensionCredit) -
    credit(input.otherCredits) -
    (input.coordinationTax ?? 0) +
    extra;
  const ytdTax = Math.max(0, roundMoney(raw, input.rounding));
  return {
    taxBase,
    beforeCredits,
    surtax: extra,
    ytdTax,
    monthTax: roundMoney(ytdTax - input.taxWithheldBefore, input.rounding),
    marginalRate: marginalRate(taxBase, brackets),
  };
}

/** The non-cumulative monthly method: one month on the monthly brackets, nothing carried over. */
export function monthlyIncomeTax(
  input: Omit<CumulativeTaxInput, 'months' | 'taxWithheldBefore'>,
): CumulativeTaxResult {
  return cumulativeIncomeTax({ ...input, months: 1, taxWithheldBefore: 0 });
}

/**
 * A fixed rate from a tax-coordination certificate, or the maximum rate (47%) for a secondary job
 * without coordination or an employee who did not file Form 101 (regulation 5(א)). Surtax is added
 * above the monthly threshold.
 */
export function fixedRateIncomeTax(
  taxBase: number,
  ratePct: number,
  rules: MonthRules,
  rounding?: MoneyRounding,
): CumulativeTaxResult {
  const beforeCredits = (taxBase * ratePct) / 100;
  const extra = surtax(taxBase, rules, 1);
  const tax = Math.max(0, roundMoney(beforeCredits + extra, rounding));
  return {
    taxBase,
    beforeCredits,
    surtax: extra,
    ytdTax: tax,
    monthTax: tax,
    marginalRate: ratePct / 100,
  };
}

/** Section 45א: 35% of employee pension deposits up to 7% of the insured income, capped. */
export function pensionCredit(input: {
  rules: MonthRules;
  months: number;
  employeeDeposits: number;
  pensionableWage: number;
}): number {
  const { pensionTax } = input.rules;
  const wage = Math.min(input.pensionableWage, input.months * pensionTax.insuredIncomeCapMonthly);
  return (
    pensionTax.creditRate * Math.min(input.employeeDeposits, pensionTax.creditMaxDepositRate * wage)
  );
}

/** Section 11: an eligible-town credit, a percentage of income up to the annual ceiling × months / 12. */
export function eligibleTownCredit(input: {
  income: number;
  months: number;
  ratePct: number;
  annualIncomeCeiling: number;
}): number {
  return (
    (input.ratePct / 100) * Math.min(input.income, (input.annualIncomeCeiling * input.months) / 12)
  );
}
