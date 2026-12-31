/**
 * Annual Leave Law, 1951, section 3(א), in calendar days including one weekly rest day per 7 days:
 * - From 1.1.2017 (amendment 15): years 1-5: 16, year 6: 18, year 7: 21, then +1 a year up to 28.
 * - Before 1.7.2016: years 1-4: 14, year 5: 16, ... (15 for years 1-4 from 1.7.2016 to 31.12.2016).
 * Working days: 6-day week = full weeks × 6 + the remainder (max 6); 5-day week = full weeks × 5 +
 * the remainder (max 5). The 5-day table matches Kol Zchut.
 */
export function annualLeaveCalendarDays(
  seniorityYear: number,
  year = 2026,
  monthInYear = 12,
): number {
  if (seniorityYear < 1) return 0;
  if (seniorityYear >= 6) return Math.min(28, seniorityYear === 6 ? 18 : 21 + (seniorityYear - 7));
  if (seniorityYear === 5) return 16;
  if (year >= 2017) return 16;
  if (year === 2016 && monthInYear >= 7) return 15;
  return 14;
}

function toWorkingDays(calendarDays: number, workDaysPerWeek: 5 | 6): number {
  const weeks = Math.floor(calendarDays / 7);
  return weeks * workDaysPerWeek + Math.min(calendarDays % 7, workDaysPerWeek);
}

export function annualLeaveDays(input: {
  seniorityYear: number;
  workDaysPerWeek: 5 | 6;
  /** Calendar year of the leave year (the 2016 amendment). Default 2026. */
  year?: number;
  monthInYear?: number;
  /** Under 18: 18 calendar days regardless of seniority. */
  minor?: boolean;
}): { calendarDays: number; workingDays: number } {
  const calendarDays = input.minor
    ? Math.max(18, annualLeaveCalendarDays(input.seniorityYear, input.year, input.monthInYear))
    : annualLeaveCalendarDays(input.seniorityYear, input.year, input.monthInYear);
  return { calendarDays, workingDays: toWorkingDays(calendarDays, input.workDaysPerWeek) };
}

/** Monthly accrual (working days) for a full-time employee: the yearly days / 12, by job percentage. */
export function monthlyLeaveAccrual(input: {
  seniorityYear: number;
  workDaysPerWeek: 5 | 6;
  jobPercentage?: number;
  year?: number;
}): number {
  const { workingDays } = annualLeaveDays(input);
  return Math.round((((workingDays / 12) * (input.jobPercentage ?? 100)) / 100) * 10_000) / 10_000;
}
