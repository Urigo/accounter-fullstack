import {
  ageOn,
  lastDayOf,
  monthOfDate,
  monthsBetween,
  type IsoDate,
  type YearMonth,
} from '../dates.js';

/**
 * Extension order for comprehensive pension insurance (from 1.1.2017): employee 6%, employer 6.5%
 * (including disability cover), severance 6%. Mandatory on the lower of the wage and the national
 * average wage. Age: men 21, women 20. Waiting period: 6 months, or from the first day for an
 * employee who already has a pension fund (deposited after 3 months or at year end).
 */
export const MANDATORY_PENSION = {
  employeePct: 6,
  employerPct: 6.5,
  severancePct: 6,
  fullSeverancePct: 8.33,
  minimumAge: { male: 21, female: 20 },
  waitingMonths: 6,
} as const;

export interface PensionFundTerms {
  employeePct: number;
  employerPct: number;
  severancePct?: number;
  /** Employer disability insurance, included in the 6.5% when the fund covers it. */
  disabilityPct?: number;
}

export interface PensionIssue {
  code:
    | 'PENSION_MISSING'
    | 'PENSION_EMPLOYEE_BELOW_MINIMUM'
    | 'PENSION_EMPLOYER_BELOW_MINIMUM'
    | 'SEVERANCE_BELOW_MINIMUM';
  message: string;
}

/** Checks a month's pension terms against the extension order. */
export function checkPensionObligations(input: {
  month: YearMonth;
  startDate: IsoDate;
  birthDate?: IsoDate | null;
  gender?: 'male' | 'female' | null;
  pension?: PensionFundTerms | null;
  /** The employee had an active pension fund when hired (entitled from day 1). */
  hadPensionBefore?: boolean;
}): PensionIssue[] {
  const issues: PensionIssue[] = [];
  const minAge = MANDATORY_PENSION.minimumAge[input.gender ?? 'male'];
  if (input.birthDate && ageOn(input.birthDate, lastDayOf(input.month)).years < minAge)
    return issues;
  const monthsEmployed = monthsBetween(monthOfDate(input.startDate), input.month);
  const due = input.hadPensionBefore
    ? monthsEmployed >= 3
    : monthsEmployed >= MANDATORY_PENSION.waitingMonths;
  if (!input.pension) {
    if (due)
      issues.push({
        code: 'PENSION_MISSING',
        message: 'No pension deposits, but the mandatory pension order applies.',
      });
    return issues;
  }
  const p = input.pension;
  if (p.employeePct < MANDATORY_PENSION.employeePct) {
    issues.push({
      code: 'PENSION_EMPLOYEE_BELOW_MINIMUM',
      message: `Employee pension ${p.employeePct}% is below the mandatory ${MANDATORY_PENSION.employeePct}%.`,
    });
  }
  if (p.employerPct + (p.disabilityPct ?? 0) < MANDATORY_PENSION.employerPct) {
    issues.push({
      code: 'PENSION_EMPLOYER_BELOW_MINIMUM',
      message: `Employer pension ${p.employerPct}% is below the mandatory ${MANDATORY_PENSION.employerPct}%.`,
    });
  }
  if ((p.severancePct ?? 0) < MANDATORY_PENSION.severancePct) {
    issues.push({
      code: 'SEVERANCE_BELOW_MINIMUM',
      message: `Severance ${p.severancePct ?? 0}% is below the mandatory ${MANDATORY_PENSION.severancePct}%.`,
    });
  }
  return issues;
}
