import { yearOf, type YearMonth } from '../dates.js';
import { roundTo } from '../money.js';
import { getRules, type GetRulesOptions } from '../rules/index.js';

/**
 * Convalescence days per year by seniority, private sector (general extension order; Kol Zchut).
 * Year 1: 5, years 2-3: 6, 4-10: 7, 11-15: 8, 16-19: 9, 20+: 10.
 */
export function convalescenceDays(seniorityYear: number): number {
  if (seniorityYear < 1) return 0;
  if (seniorityYear <= 1) return 5;
  if (seniorityYear <= 3) return 6;
  if (seniorityYear <= 10) return 7;
  if (seniorityYear <= 15) return 8;
  if (seniorityYear <= 19) return 9;
  return 10;
}

/**
 * 2024 and 2025: the value of one convalescence day is deducted from the payment and remitted to the
 * Tax Authority (half a day for low earners). Prorated by job percentage and the part of the year
 * worked. Laws freezing and reducing convalescence pay in 2024 and 2025; Kol Zchut.
 */
export const CONVALESCENCE_REDUCTION: Record<
  number,
  { fullDay: number; halfDayWageLimit: number }
> = {
  2024: { fullDay: 418, halfDayWageLimit: 6000 },
  2025: { fullDay: 418, halfDayWageLimit: 6150 },
};

export interface ConvalescenceResult {
  /** Days for the year, before job percentage. */
  days: number;
  dailyRate: number;
  /** days × rate × job percentage × share of the year. */
  gross: number;
  /** The 2024/2025 deduction remitted to the Tax Authority (0 in other years). */
  reduction: number;
  /** What the employee receives. */
  net: number;
}

/**
 * Convalescence pay for one convalescence year. Entitlement starts after a full year of work and
 * then covers the first year too; `seniorityYear` is the year of employment being paid (1 = first).
 */
export function convalescencePay(input: {
  /** The month the payment is made (selects the daily rate and the reduction year). */
  month: YearMonth;
  seniorityYear: number;
  jobPercentage?: number;
  /** Share of the convalescence year worked, 0..1 (default 1). */
  yearShare?: number;
  /** Average monthly wage over the 3 months before the reduction's reference date (for the half-day test). */
  averageRecentWage?: number;
  dailyRateOverride?: number;
  options?: GetRulesOptions;
}): ConvalescenceResult {
  const days = convalescenceDays(input.seniorityYear);
  const dailyRate =
    input.dailyRateOverride ??
    getRules(input.month, { allowFallbackToLatestYear: true, ...input.options })
      .convalescenceDailyRate;
  const fraction = ((input.jobPercentage ?? 100) / 100) * (input.yearShare ?? 1);
  const gross = roundTo(days * dailyRate * fraction, 2);
  const red = CONVALESCENCE_REDUCTION[yearOf(input.month)];
  let reduction = 0;
  if (red && gross > 0) {
    const half =
      input.averageRecentWage !== undefined &&
      input.averageRecentWage <= red.halfDayWageLimit * ((input.jobPercentage ?? 100) / 100);
    reduction = roundTo((half ? red.fullDay / 2 : red.fullDay) * fraction, 2);
  }
  return { days, dailyRate, gross, reduction, net: roundTo(gross - reduction, 2) };
}
