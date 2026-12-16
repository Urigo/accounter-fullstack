import { monthsBetween, yearOf, type YearMonth } from '../dates.js';
import type { GetRulesOptions } from '../rules/index.js';
import { getRules } from '../rules/index.js';
import type { BlCategory } from '../rules/types.js';
import { addRaw, blRaw, reducedBandWages, subRaw, type BlRaw } from './contributions.js';

/** One earlier month as Bituach Leumi saw it, for spreading a later additional payment. */
export interface BlMonthRecord {
  month: YearMonth;
  /** Insurable income reported for that month (before attributions from later payments). */
  insurableIncome: number;
  /** The employee's reduced band that month, when it was not the standard one. */
  employeeReducedThreshold?: number;
  /** The employer's reduced band that month, when it was not the standard one. */
  employerReducedThreshold?: number;
  category?: BlCategory;
  /** false for a full month not worked (unpaid leave, maternity, work injury): skipped. */
  worked?: boolean;
}

/**
 * - `regulation5` (default): BTL regulation 5 of the NI (Payment of and Exemption from Contributions)
 *   Regulations, 1995, as amended from 1.6.2014. An additional payment (bonus, profit share, 13th
 *   salary; not wage differences) of at least 25% of the minimum wage is divided by 12 and added to
 *   the payment month and each of the 11 months before it (across years); with fewer months worked
 *   for the employer, by the number of months worked. Smaller payments stay in the payment month.
 * - `fillToMax`: fill the payment month up to the maximum insurable income, then the earlier months
 *   of the same calendar year, most recent first, each up to its maximum; anything left stays in the
 *   payment month (above the maximum, so it is not insurable).
 * - `none`: everything in the payment month.
 */
export type SpreadingMethod = 'regulation5' | 'fillToMax' | 'none';

export interface Attribution {
  month: YearMonth;
  amount: number;
}

export function spreadAdditionalPayment(input: {
  amount: number;
  month: YearMonth;
  method: SpreadingMethod;
  /** 25% of the minimum wage in the payment month. */
  spreadThreshold: number;
  priorMonths: readonly BlMonthRecord[];
  /** Regular insurable income of the payment month and its maximum (for `fillToMax`). */
  currentRegularInsurable: number;
  currentMaxInsurable: number;
  rulesOptions?: GetRulesOptions;
}): Attribution[] {
  const { amount, month } = input;
  if (input.method === 'none' || amount <= 0 || amount < input.spreadThreshold) {
    return [{ month, amount }];
  }
  if (input.method === 'regulation5') {
    const prior = input.priorMonths
      .filter(p => p.worked !== false)
      .filter(p => {
        const back = monthsBetween(p.month, month);
        return back >= 1 && back <= 11;
      })
      .sort((a, b) => b.month.localeCompare(a.month));
    const months = [month, ...new Set(prior.map(p => p.month))].slice(0, 12);
    const share = amount / months.length;
    return months.map(m => ({ month: m, amount: share }));
  }
  // fillToMax
  const result: Attribution[] = [];
  let left = amount;
  const room = Math.max(0, input.currentMaxInsurable - input.currentRegularInsurable);
  const here = Math.min(left, room);
  left -= here;
  const prior = input.priorMonths
    .filter(p => p.worked !== false && p.month < month && yearOf(p.month) === yearOf(month))
    .sort((a, b) => b.month.localeCompare(a.month));
  for (const p of prior) {
    if (left <= 0) break;
    const max = getRules(p.month, input.rulesOptions).bituachLeumi.maxInsurable;
    const r = Math.max(0, max - p.insurableIncome);
    const put = Math.min(left, r);
    if (put > 0) result.push({ month: p.month, amount: put });
    left -= put;
  }
  return [{ month, amount: here + left }, ...result];
}

/**
 * The contributions due now for the parts of a payment attributed to earlier months: for each
 * month, contributions on (its insurable income + the share) less those on its insurable income,
 * at that month's rates and bands.
 */
export function contributionsOnEarlierMonths(input: {
  attributions: readonly Attribution[];
  priorMonths: readonly BlMonthRecord[];
  defaultCategory: BlCategory;
  rulesOptions?: GetRulesOptions;
}): {
  raw: BlRaw;
  perMonth: Array<Attribution & { raw: BlRaw }>;
  /** The part of the attributions in those months' reduced band (the employee's). */
  reducedWages: number;
} {
  let raw: BlRaw = { employeeTotal: 0, health: 0, employer: 0 };
  let reducedWages = 0;
  const perMonth: Array<Attribution & { raw: BlRaw }> = [];
  for (const a of input.attributions) {
    const record = input.priorMonths.find(p => p.month === a.month);
    const base = record?.insurableIncome ?? 0;
    const rules = getRules(a.month, { ...input.rulesOptions, allowFallbackToLatestYear: true });
    const rates = rules.bituachLeumi.rates[record?.category ?? input.defaultCategory];
    const bands = {
      employeeReducedThreshold:
        record?.employeeReducedThreshold ?? rules.bituachLeumi.reducedThreshold,
      employerReducedThreshold:
        record?.employerReducedThreshold ?? rules.bituachLeumi.reducedThreshold,
      maxInsurable: rules.bituachLeumi.maxInsurable,
    };
    const diff = subRaw(blRaw(base + a.amount, rates, bands), blRaw(base, rates, bands));
    raw = addRaw(raw, diff);
    reducedWages += reducedBandWages(base + a.amount, bands) - reducedBandWages(base, bands);
    perMonth.push({ ...a, raw: diff });
  }
  return { raw, perMonth, reducedWages };
}
