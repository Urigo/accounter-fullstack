import {
  addMonths,
  monthOfDate,
  monthsBetween,
  monthsCountedInTaxYear,
  parseDate,
  toYearMonth,
  yearOf,
  type IsoDate,
  type YearMonth,
} from '../dates.js';
import { roundTo } from '../money.js';
import { getRules, type GetRulesOptions } from '../rules/index.js';
import type { ChildPointsByAge, CreditPointRules } from '../rules/types.js';

export interface ChildFact {
  /** Birth date, or at least the birth year (points depend on the calendar year only). */
  birthDate?: IsoDate;
  birthYear?: number;
  /** The child lives with the employee (Form 101 section 7 vs section 8). Default true. */
  livesWithEmployee?: boolean;
  /** Section 45: a child with a disability (2 points; for a couple, claimed by one parent). */
  disabled?: boolean;
  /**
   * A mother may move 1 birth-year point to the next tax year (section 66(ג)(4)(א1)). Set it on the
   * child: the birth year loses 1 point and the next year gains 1.
   */
  deferBirthYearPoint?: boolean;
}

export type DegreeKind = 'bachelor' | 'master' | 'medicine';

export interface DegreeFact {
  kind: DegreeKind;
  /** The calendar year studies (or the required internship) ended. */
  completedYear: number;
  /** Years of study (limits the number of years with points for completions from 2023). */
  studyYears?: number;
  /** For degrees completed 2014-2022: the one tax year chosen (the year after, or the one after). */
  chosenYear?: number;
}

/**
 * Form 101 facts that determine credit points (נקודות זיכוי). Everything optional except gender.
 */
export interface Form101Facts {
  gender: 'male' | 'female';
  /** Israeli resident (section 34 + 36). Default true. */
  resident?: boolean;
  children?: ChildFact[];
  /**
   * A parent in a single-parent family (section 40(ב)(1), (2)): for the children who live with them,
   * the mother table and 1 extra point.
   */
  singleParent?: boolean;
  /**
   * הורה יחיד: the other parent died or is not registered. Both parent tables plus 1 point
   * (section 40(ב)(1ב)).
   */
  soleParent?: boolean;
  /**
   * Section 40(ב)(2): a parent living apart from the child who shares its maintenance; up to 1 point
   * by the share of the cost (0..1). Not given to a single or sole parent with a child at home, who
   * gets the extra point instead.
   */
  childMaintenanceShare?: number;
  /**
   * Section 40א: a divorced person, now married to someone else, who pays alimony (or whose spouse
   * does) to the former spouse. Child support does not count.
   */
  paysAlimonyRemarried?: boolean;
  degrees?: DegreeFact[];
  /** Section 39א: regular or national service. */
  dischargedSoldier?: { dischargeDate: IsoDate; serviceMonths: number };
  /** Section 35: date of immigration (first time an "עולה"). */
  newImmigrant?: { arrivalDate: IsoDate };
  /** Section 39ב (from 2026): days of reserve duty as a combat soldier in the previous tax year. */
  combatReserveDaysPreviousYear?: number;
  /** Section 39ב points given as a number, instead of the days. */
  reservistPoints?: number;
  /** Points granted by the assessing officer, or anything this package does not model. */
  additionalPoints?: number;
}

export interface CreditPointsLine {
  code:
    | 'RESIDENT'
    | 'WOMAN'
    | 'CHILDREN'
    | 'DISABLED_CHILD'
    | 'SINGLE_PARENT'
    | 'CHILD_MAINTENANCE'
    | 'ALIMONY'
    | 'DEGREE'
    | 'DISCHARGED_SOLDIER'
    | 'NEW_IMMIGRANT'
    | 'RESERVIST'
    | 'ADDITIONAL';
  points: number;
  detail?: string;
}

export interface CreditPointsResult {
  month: YearMonth;
  total: number;
  lines: CreditPointsLine[];
}

function childAgeKey(age: number): keyof ChildPointsByAge | null {
  if (age < 0 || age > 18) return null;
  if (age <= 5) return age as 0 | 1 | 2 | 3 | 4 | 5;
  if (age <= 12) return '6-12';
  if (age <= 17) return '13-17';
  return 18;
}

function childBirthYear(c: ChildFact): number | null {
  if (c.birthYear !== undefined) return c.birthYear;
  if (c.birthDate) return parseDate(c.birthDate).year;
  return null;
}

/** Parent points of one child in a tax year, by the employee's situation. */
export function childPoints(
  facts: Form101Facts,
  child: ChildFact,
  year: number,
  rules: CreditPointRules,
): number {
  const birthYear = childBirthYear(child);
  if (birthYear === null) return 0;
  const key = childAgeKey(year - birthYear);
  if (key === null) return 0;
  const livesWith = child.livesWithEmployee ?? true;
  let points: number;
  if (facts.soleParent && livesWith) {
    points = rules.motherByAge[key] + rules.fatherByAge[key];
  } else if (livesWith && (facts.gender === 'female' || facts.singleParent)) {
    points = rules.motherByAge[key];
  } else {
    points = rules.fatherByAge[key];
  }
  const motherTable =
    livesWith && (facts.gender === 'female' || facts.singleParent || facts.soleParent);
  if (child.deferBirthYearPoint && motherTable) {
    if (year === birthYear) points -= 1;
    if (year === birthYear + 1) points += 1;
  }
  return points;
}

/** Section 40ג points of one degree in a tax year. */
export function degreePoints(degree: DegreeFact, year: number): number {
  const after = year - degree.completedYear;
  if (after < 1) return 0;
  if (degree.completedYear >= 2023) {
    if (degree.kind === 'bachelor') return after <= Math.min(degree.studyYears ?? 3, 3) ? 1 : 0;
    if (degree.kind === 'master') return after <= Math.min(degree.studyYears ?? 2, 2) ? 0.5 : 0;
    // doctorate in medicine or dentistry: 1 point for 3 years, then 0.5 for 2 years
    if (after <= 3) return 1;
    return after <= 5 ? 0.5 : 0;
  }
  if (degree.completedYear >= 2014) {
    const chosen = degree.chosenYear ?? degree.completedYear + 1;
    if (year !== chosen) return 0;
    return degree.kind === 'master' ? 0.5 : 1;
  }
  return 0;
}

/**
 * Section 39א: for the 36 months after the discharge month, 2 points a year (1/6 a month) after a full
 * service (a man 23 months, a woman 22), else 1 point a year after at least 12 months.
 */
export function dischargedSoldierPoints(facts: Form101Facts, month: YearMonth): number {
  const s = facts.dischargedSoldier;
  if (!s) return 0;
  const since = monthsBetween(monthOfDate(s.dischargeDate), month);
  if (since < 1 || since > 36) return 0;
  const full = facts.gender === 'male' ? 23 : 22;
  if (s.serviceMonths >= full) return 2;
  return s.serviceMonths >= 12 ? 1 : 0;
}

/**
 * Section 35 as amended by amendment 262 (from 2022), in monthly-payroll points (the statute's
 * "1/4 point a month" is 3 points on a monthly payslip). The arrival month is month 1.
 * - Arrived before 2022: months 1-18: 3, 19-30: 2, 31-42: 1.
 * - Arrived from 2022: months 1-12: 1, 13-30: 3, 31-42: 2, 43-54: 1.
 */
export function newImmigrantPoints(facts: Form101Facts, month: YearMonth): number {
  const imm = facts.newImmigrant;
  if (!imm) return 0;
  const index = monthsBetween(monthOfDate(imm.arrivalDate), month) + 1;
  if (index < 1) return 0;
  if (parseDate(imm.arrivalDate).year < 2022) {
    if (index <= 18) return 3;
    if (index <= 30) return 2;
    return index <= 42 ? 1 : 0;
  }
  if (index <= 12) return 1;
  if (index <= 30) return 3;
  if (index <= 42) return 2;
  return index <= 54 ? 1 : 0;
}

/**
 * Section 39ב: points for days of reserve duty as a combat soldier in the year before `year`.
 * - Tax years 2026-2027 (temporary order): 30-39 days 0.5, 40-49 days 0.75, 50 days 1.
 * - From tax year 2028: 20 days 0.75.
 * - Then 0.25 for every 5 full days more, up to 4 points in all.
 */
export function combatReservistPoints(daysPreviousYear: number, year: number): number {
  if (year < 2026) return 0;
  const withMoreDays = (from: number, points: number) =>
    Math.min(4, points + 0.25 * Math.floor((daysPreviousYear - from) / 5));
  if (year >= 2028) return daysPreviousYear >= 20 ? withMoreDays(20, 0.75) : 0;
  if (daysPreviousYear >= 50) return withMoreDays(50, 1);
  if (daysPreviousYear >= 40) return 0.75;
  return daysPreviousYear >= 30 ? 0.5 : 0;
}

/** The credit points the law grants for a month, from Form 101 facts. */
export function creditPointsFromForm101(
  facts: Form101Facts,
  month: YearMonth,
  options: GetRulesOptions = {},
): CreditPointsResult {
  const rules = getRules(month, { allowFallbackToLatestYear: true, ...options }).creditPoints;
  const year = yearOf(month);
  const lines: CreditPointsLine[] = [];
  const add = (code: CreditPointsLine['code'], points: number, detail?: string) => {
    if (points !== 0) lines.push({ code, points, ...(detail ? { detail } : {}) });
  };
  if (facts.resident ?? true) {
    add('RESIDENT', rules.residentBase);
    if (facts.gender === 'female') add('WOMAN', rules.womanExtra);
  }
  let children = 0;
  let disabled = 0;
  for (const c of facts.children ?? []) {
    children += childPoints(facts, c, year, rules);
    const by = childBirthYear(c);
    if (c.disabled && by !== null && year - by <= 18) disabled += rules.disabledChild;
  }
  add('CHILDREN', children);
  add('DISABLED_CHILD', disabled);
  const minors = (facts.children ?? []).filter(c => {
    const by = childBirthYear(c);
    return by !== null && year - by >= 0 && year - by <= 18;
  });
  const minorAtHome = minors.some(c => c.livesWithEmployee ?? true);
  const minorElsewhere = minors.some(c => c.livesWithEmployee === false);
  if ((facts.singleParent || facts.soleParent) && minorAtHome) {
    add('SINGLE_PARENT', rules.singleParentExtra);
  } else if (facts.childMaintenanceShare && minorElsewhere) {
    add('CHILD_MAINTENANCE', Math.min(1, Math.max(0, facts.childMaintenanceShare)));
  }
  if (facts.paysAlimonyRemarried) add('ALIMONY', 1);
  add(
    'DEGREE',
    (facts.degrees ?? []).reduce((s, d) => s + degreePoints(d, year), 0),
  );
  add('DISCHARGED_SOLDIER', dischargedSoldierPoints(facts, month));
  add('NEW_IMMIGRANT', newImmigrantPoints(facts, month));
  if (year >= 2026) {
    const days = facts.combatReserveDaysPreviousYear ?? 0;
    add('RESERVIST', facts.reservistPoints ?? combatReservistPoints(days, year));
  }
  add('ADDITIONAL', facts.additionalPoints ?? 0);
  return {
    month,
    total: roundTo(
      lines.reduce((s, l) => s + l.points, 0),
      4,
    ),
    lines,
  };
}

/**
 * Credit points to apply this month so that the year's total equals the entitlement, the way
 * payroll software applies a late claim: one month's catch-up.
 *
 * points = Σ entitlement over the months counted this tax year (from January or the start month,
 * this month included) − points already applied this year.
 */
export function catchUpCreditPoints(input: {
  month: YearMonth;
  startDate?: IsoDate | null;
  /** Points the law grants per month: a fixed number, or a function of the month. */
  entitlement: number | ((month: YearMonth) => number);
  /** Points applied on the earlier payslips of the tax year. */
  appliedBefore: number;
}): { points: number; entitledToDate: number } {
  const k = monthsCountedInTaxYear(input.month, input.startDate);
  const first = addMonths(input.month, -(k - 1));
  let entitled = 0;
  for (let i = 0; i < k; i++) {
    const m = addMonths(first, i);
    entitled += typeof input.entitlement === 'number' ? input.entitlement : input.entitlement(m);
  }
  return {
    points: roundTo(entitled - input.appliedBefore, 4),
    entitledToDate: roundTo(entitled, 4),
  };
}

/** The year's total credit points under the law for months `fromMonth`..December. */
export function annualCreditPoints(facts: Form101Facts, year: number, fromMonth = 1): number {
  let total = 0;
  for (let m = fromMonth; m <= 12; m++)
    total += creditPointsFromForm101(facts, toYearMonth(year, m)).total;
  return roundTo(total, 4);
}
