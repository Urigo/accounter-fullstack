import { ageOn, lastDayOf, type IsoDate, type YearMonth } from '../dates.js';
import { roundTo } from '../money.js';
import { getRules, type GetRulesOptions } from '../rules/index.js';
import type { MinimumWagePeriod } from '../rules/types.js';

/**
 * Youth minimum wage as a share of the adult one (Minimum Wage (Working Youth and Apprentices)
 * Regulations, 1987; Kol Zchut). Youth hourly rates are the monthly amount / 173.
 */
export const YOUTH_MINIMUM_WAGE_SHARE = {
  under16: 0.7,
  under17: 0.75,
  under18: 0.83,
  apprentice: 0.6,
} as const;

export interface MinimumWage extends MinimumWagePeriod {
  /** The share of the adult minimum that applies (1 for adults). */
  share: number;
}

/** The minimum wage in force in a month, adjusted for a minor when a birth date is given. */
export function minimumWage(
  month: YearMonth,
  birthDate?: IsoDate | null,
  options?: GetRulesOptions,
): MinimumWage {
  const base = getRules(month, { allowFallbackToLatestYear: true, ...options }).minimumWage;
  let share = 1;
  if (birthDate) {
    const age = ageOn(birthDate, lastDayOf(month)).years;
    if (age < 16) share = YOUTH_MINIMUM_WAGE_SHARE.under16;
    else if (age < 17) share = YOUTH_MINIMUM_WAGE_SHARE.under17;
    else if (age < 18) share = YOUTH_MINIMUM_WAGE_SHARE.under18;
  }
  if (share === 1) return { ...base, share };
  const monthly = roundTo(base.monthly * share, 2);
  return {
    ...base,
    share,
    monthly,
    hourly: roundTo(monthly / 173, 2),
    dailySixDayWeek: roundTo(base.dailySixDayWeek * share, 2),
    dailyFiveDayWeek: roundTo(base.dailyFiveDayWeek * share, 2),
  };
}

export interface MinimumWageCheck {
  ok: boolean;
  required: number;
  actual: number;
  shortfall: number;
}

/**
 * Whether pay meets the minimum wage. Monthly workers: the minimum-wage components (base and fixed
 * allowances) against the monthly minimum × job percentage × the share of the month employed.
 * Hourly workers: the hourly rate against the hourly minimum.
 */
export function checkMinimumWage(input: {
  month: YearMonth;
  birthDate?: IsoDate | null;
  payBasis: 'monthly' | 'hourly' | 'daily';
  /** Monthly: the pay that counts. Hourly / daily: the rate. */
  amount: number;
  jobPercentage?: number;
  /** Share of the month employed (partial month), 0..1. */
  monthShare?: number;
  workDaysPerWeek?: 5 | 6;
  options?: GetRulesOptions;
}): MinimumWageCheck {
  const mw = minimumWage(input.month, input.birthDate, input.options);
  let required: number;
  if (input.payBasis === 'hourly') required = mw.hourly;
  else if (input.payBasis === 'daily')
    required = input.workDaysPerWeek === 6 ? mw.dailySixDayWeek : mw.dailyFiveDayWeek;
  else
    required = roundTo(
      mw.monthly * ((input.jobPercentage ?? 100) / 100) * (input.monthShare ?? 1),
      2,
    );
  const shortfall = roundTo(Math.max(0, required - input.amount), 2);
  return { ok: shortfall === 0, required, actual: input.amount, shortfall };
}
