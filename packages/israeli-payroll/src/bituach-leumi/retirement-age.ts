import { parseDate, reachesAgeIn, type IsoDate, type YearMonth } from '../dates.js';

/**
 * Retirement age (גיל הפרישה) under Schedule א1 of the National Insurance Law, as amended in 2022
 * (BTL general circular 1544). Men: 67. Women: by birth date, rising to 65 for those born from 1970.
 */
export function retirementAge(
  gender: 'male' | 'female',
  birthDate: IsoDate,
): { years: number; months: number } {
  if (gender === 'male') return { years: 67, months: 0 };
  const { year, month } = parseDate(birthDate);
  const ym = year * 100 + month;
  if (ym <= 194_406) return { years: 60, months: 0 };
  if (ym <= 194_408) return { years: 60, months: 4 };
  if (ym <= 194_504) return { years: 60, months: 8 };
  if (ym <= 194_512) return { years: 61, months: 0 };
  if (ym <= 194_608) return { years: 61, months: 4 };
  if (ym <= 194_704) return { years: 61, months: 8 };
  if (year <= 1959) return { years: 62, months: 0 };
  const byYear: Record<number, [number, number]> = {
    1960: [62, 4],
    1961: [62, 8],
    1962: [63, 0],
    1963: [63, 3],
    1964: [63, 6],
    1965: [63, 9],
    1966: [64, 0],
    1967: [64, 3],
    1968: [64, 6],
    1969: [64, 9],
  };
  const [years, months] = byYear[year] ?? [65, 0];
  return { years, months };
}

/** The age at which old-age pension is paid regardless of income. */
export const ELIGIBILITY_AGE = 70;

/**
 * Whether a person has reached an age "in" a payroll month. `birthdayMonth`: the month the birthday
 * falls in already counts (the default; e.g. an employee pays NI from the month they turn 18).
 * `monthAfter`: from the month after the birthday.
 */
export function hasReachedAge(
  birthDate: IsoDate,
  month: YearMonth,
  age: { years: number; months: number },
  transition: 'birthdayMonth' | 'monthAfter' = 'birthdayMonth',
): boolean {
  if (transition === 'birthdayMonth') return reachesAgeIn(birthDate, month, age.years, age.months);
  // reached by the end of the previous month
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return reachesAgeIn(birthDate, prev, age.years, age.months);
}
