import type { BlMonthRecord } from './bituach-leumi/spreading.js';
import { monthsBetween, type YearMonth } from './dates.js';
import { emptyExcess } from './funds/excess.js';
import type { YtdState } from './types.js';

/** An empty year-to-date state for a tax year. */
export function emptyYtd(taxYear: number, blRecentMonths: BlMonthRecord[] = []): YtdState {
  return {
    taxYear,
    lastMonth: null,
    payslips: 0,
    gross: 0,
    taxableIncome: 0,
    insurableIncome: 0,
    reserveDutyPay: 0,
    coordinationIncome: 0,
    coordinationTax: 0,
    incomeTax: 0,
    personalCredit: 0,
    creditPointsApplied: 0,
    pensionEmployee: 0,
    pensionEmployer: 0,
    severance: 0,
    disability: 0,
    pensionableWage: 0,
    trainingFundEmployee: 0,
    trainingFundEmployer: 0,
    trainingFundWage: 0,
    nationalInsurance: 0,
    health: 0,
    employerNationalInsurance: 0,
    excess: {
      trainingFund: emptyExcess(),
      employerPension: emptyExcess(),
      severance: emptyExcess(),
    },
    blRecentMonths,
  };
}

/** The state to start a new tax year with: everything resets except the Bituach Leumi history. */
export function startTaxYear(previous: YtdState | undefined, taxYear: number): YtdState {
  return emptyYtd(taxYear, previous ? [...previous.blRecentMonths] : []);
}

/** Keep the Bituach Leumi months a later payment in `month` may still be spread over. */
export function trimBlHistory(records: BlMonthRecord[], month: YearMonth): BlMonthRecord[] {
  return records
    .filter(r => monthsBetween(r.month, month) <= 11 && monthsBetween(r.month, month) >= 0)
    .sort((a, b) => a.month.localeCompare(b.month));
}
