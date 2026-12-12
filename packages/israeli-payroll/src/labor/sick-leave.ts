import { roundTo } from '../money.js';

/** Sick Pay Law, 1976, section 4: 1.5 days per full month, up to 90 days. */
export const SICK_DAYS_PER_MONTH = 1.5;
export const SICK_DAYS_MAX = 90;

/**
 * Sick-day balance after accruing for some months and using some days. A partial month accrues in
 * proportion (pass a fraction).
 */
export function accrueSickDays(input: {
  balance: number;
  monthsWorked: number;
  used?: number;
}): number {
  const accrued = input.balance + SICK_DAYS_PER_MONTH * input.monthsWorked;
  return roundTo(Math.max(0, Math.min(SICK_DAYS_MAX, accrued) - (input.used ?? 0)), 4);
}

/**
 * Sick pay for one continuous absence (section 2): day 1 unpaid, days 2-3 at half pay, from day 4
 * full pay. With `periodicTreatment` (section 2(א1), serious illness treatments) every day is paid in
 * full. Days beyond the available balance are unpaid.
 */
export function sickPay(input: {
  days: number;
  dailyWage: number;
  balance?: number;
  periodicTreatment?: boolean;
}): { paidDays: number; amount: number; daysCharged: number; percentByDay: number[] } {
  const available = input.balance ?? Number.POSITIVE_INFINITY;
  const percentByDay: number[] = [];
  let amount = 0;
  let charged = 0;
  for (let d = 1; d <= input.days; d++) {
    let pct = input.periodicTreatment ? 1 : d === 1 ? 0 : d <= 3 ? 0.5 : 1;
    if (charged >= available) pct = 0;
    else charged += 1;
    percentByDay.push(pct);
    amount += pct * input.dailyWage;
  }
  return {
    paidDays: percentByDay.filter(p => p > 0).length,
    amount: roundTo(amount, 2),
    daysCharged: charged,
    percentByDay,
  };
}
