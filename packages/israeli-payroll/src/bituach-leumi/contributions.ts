import { daysInMonth, employedDaysInMonth, type IsoDate, type YearMonth } from '../dates.js';
import { roundMoney, type MoneyRounding } from '../money.js';
import type { BlRates, MonthRules } from '../rules/index.js';
import type { BlCategory } from '../rules/types.js';
import { ELIGIBILITY_AGE, hasReachedAge, retirementAge } from './retirement-age.js';

export interface BlPerson {
  birthDate?: IsoDate | null;
  gender?: 'male' | 'female' | null;
  controllingShareholder?: boolean;
  /** Receives an old-age pension (קצבת אזרח ותיק). */
  receivesOldAgePension?: boolean;
}

/** The Bituach Leumi category of a person in a month. Without a birth date: 18 to retirement age. */
export function blCategory(
  person: BlPerson,
  month: YearMonth,
  transition: 'birthdayMonth' | 'monthAfter' = 'birthdayMonth',
): BlCategory {
  const cs = !!person.controllingShareholder;
  if (person.birthDate) {
    if (!hasReachedAge(person.birthDate, month, { years: 18, months: 0 }, transition)) {
      return cs ? 'under18ControllingShareholder' : 'under18';
    }
    const gender = person.gender ?? 'male';
    const retired = hasReachedAge(
      person.birthDate,
      month,
      retirementAge(gender, person.birthDate),
      transition,
    );
    if (retired) {
      const seventy = hasReachedAge(
        person.birthDate,
        month,
        { years: ELIGIBILITY_AGE, months: 0 },
        transition,
      );
      if (person.receivesOldAgePension || seventy) {
        return cs ? 'oldAgePensionerControllingShareholder' : 'oldAgePensioner';
      }
      if (cs) return 'controllingShareholderRetirementTo70';
      const sixtySeven = hasReachedAge(
        person.birthDate,
        month,
        { years: 67, months: 0 },
        transition,
      );
      return gender === 'female' && !sixtySeven ? 'womanRetirementTo67' : 'retirementTo70';
    }
  } else if (person.receivesOldAgePension) {
    return cs ? 'oldAgePensionerControllingShareholder' : 'oldAgePensioner';
  }
  return cs ? 'controllingShareholder' : 'regular';
}

/** Form 102 column: 1 regular employees, 2 controlling shareholders, 3 everyone else. */
export function form102Column(category: BlCategory): 1 | 2 | 3 {
  if (category === 'regular') return 1;
  if (category === 'controllingShareholder') return 2;
  return 3;
}

export interface BlBands {
  /** Reduced band for the employee's share (0 when another employer applies it). */
  employeeReducedThreshold: number;
  /** Reduced band for the employer's share. */
  employerReducedThreshold: number;
  maxInsurable: number;
}

/**
 * The bands of a month. The reduced band applies in full in a partial month, as payroll software
 * (Tamal) reports it on Form 102; `prorateInPartialMonth` prorates it by calendar days. An employee whose other employer applies the reduced band gets
 * none here (section 345ב: only the main employer applies it); payroll software keeps it for the
 * employer's share.
 */
export function blBands(input: {
  rules: MonthRules;
  month: YearMonth;
  startDate?: IsoDate | null;
  endDate?: IsoDate | null;
  noReducedBand?: boolean;
  prorateInPartialMonth?: boolean;
  employerKeepsReducedBand?: boolean;
}): BlBands {
  let threshold = input.rules.bituachLeumi.reducedThreshold;
  if (input.prorateInPartialMonth ?? false) {
    const days = employedDaysInMonth(input.month, input.startDate, input.endDate);
    const total = daysInMonth(input.month);
    if (days > 0 && days < total) threshold = (threshold * days) / total;
  }
  return {
    employeeReducedThreshold: input.noReducedBand ? 0 : threshold,
    employerReducedThreshold:
      input.noReducedBand && !(input.employerKeepsReducedBand ?? true) ? 0 : threshold,
    maxInsurable: input.rules.bituachLeumi.maxInsurable,
  };
}

/** Unrounded contributions. */
export interface BlRaw {
  employeeTotal: number;
  health: number;
  employer: number;
}

export function blRaw(insurable: number, rates: BlRates, bands: BlBands): BlRaw {
  const ins = Math.max(0, Math.min(insurable, bands.maxInsurable));
  const lowE = Math.min(ins, bands.employeeReducedThreshold);
  const highE = ins - lowE;
  const lowR = Math.min(ins, bands.employerReducedThreshold);
  const highR = ins - lowR;
  const health = lowE * rates.employeeHealthReduced + highE * rates.employeeHealthFull;
  const employeeTotal =
    lowE * (rates.employeeNiReduced + rates.employeeHealthReduced) +
    highE * (rates.employeeNiFull + rates.employeeHealthFull);
  const employer = lowR * rates.employerReduced + highR * rates.employerFull;
  return { employeeTotal, health, employer };
}

/** The part of an insurable income in the employee's reduced band. */
export function reducedBandWages(
  insurable: number,
  bands: Pick<BlBands, 'employeeReducedThreshold' | 'maxInsurable'>,
): number {
  return Math.min(
    Math.max(0, Math.min(insurable, bands.maxInsurable)),
    bands.employeeReducedThreshold,
  );
}

export const addRaw = (a: BlRaw, b: BlRaw): BlRaw => ({
  employeeTotal: a.employeeTotal + b.employeeTotal,
  health: a.health + b.health,
  employer: a.employer + b.employer,
});

export const subRaw = (a: BlRaw, b: BlRaw): BlRaw => ({
  employeeTotal: a.employeeTotal - b.employeeTotal,
  health: a.health - b.health,
  employer: a.employer - b.employer,
});

export interface BlAmounts {
  nationalInsurance: number;
  health: number;
  employeeTotal: number;
  employer: number;
}

/**
 * Rounded the way payroll software does it: the employee total (NI + health) and health are rounded
 * separately and NI is the difference, so NI + health always equals the rounded total.
 */
export function roundBl(raw: BlRaw, rounding: MoneyRounding = 'shekel'): BlAmounts {
  const employeeTotal = roundMoney(raw.employeeTotal, rounding);
  const health = roundMoney(raw.health, rounding);
  return {
    employeeTotal,
    health,
    nationalInsurance: roundMoney(employeeTotal - health, 'agora'),
    employer: roundMoney(raw.employer, rounding),
  };
}

/** Contributions on one month's insurable income. */
export function blContributions(
  insurable: number,
  rates: BlRates,
  bands: BlBands,
  rounding?: MoneyRounding,
): BlAmounts {
  return roundBl(blRaw(insurable, rates, bands), rounding);
}
