import {
  listYearsLatestFirst,
  type YearBounds,
} from '../../../../hooks/use-business-year-range.js';
import { t } from '../../../../i18n/index.js';

/** A year of the year select: every business year is listed, the unsupported ones disabled */
export interface Form1214YearOption {
  year: number;
  disabled: boolean;
  /** Why the year cannot be picked; only for a disabled year */
  reason?: string;
}

/** Supported tax years, latest first (the server lists them in no promised order). */
export function sortForm1214Years(supportedYears: readonly number[]): number[] {
  return [...new Set(supportedYears)].sort((a, b) => b - a);
}

/**
 * The year select's options, latest first: the business's years (`useBusinessYearRange`), enabled
 * when form 1214 supports them (the generator has a layout for the year) and otherwise disabled,
 * with the reason. Supported years outside the business's years are not offered.
 */
export function getForm1214YearOptions(
  bounds: YearBounds,
  supportedYears: readonly number[],
  currentYear: number = new Date().getFullYear(),
): Form1214YearOption[] {
  return listYearsLatestFirst(bounds).map(year => {
    if (supportedYears.includes(year)) {
      return { year, disabled: false };
    }
    return {
      year,
      disabled: true,
      reason:
        year >= currentYear
          ? t('Tax year not over yet')
          : t('No form 1214 layout for this year yet'),
    };
  });
}

/**
 * The tax year the page shows: the URL's `?year=` when it is an enabled option, otherwise the
 * latest enabled one. Undefined while the options are unknown, or when none is enabled.
 */
export function resolveForm1214Year(
  yearParam: string | null,
  options: readonly Form1214YearOption[],
): number | undefined {
  const enabled = options.filter(option => !option.disabled).map(option => option.year);
  if (enabled.length === 0) {
    return undefined;
  }
  if (yearParam && /^\d{4}$/.test(yearParam)) {
    const year = Number.parseInt(yearParam, 10);
    if (enabled.includes(year)) {
      return year;
    }
  }
  return Math.max(...enabled);
}

/** Why form 1214 is not available for `year`: a disabled option's reason, or why it isn't listed */
export function form1214UnavailableReason(
  year: number,
  options: readonly Form1214YearOption[],
): string {
  const option = options.find(candidate => candidate.year === year);
  if (option?.reason) {
    return option.reason;
  }
  const years = options.map(candidate => candidate.year);
  if (years.length > 0 && year > Math.max(...years)) {
    return t('After the current year');
  }
  return t("Before the business's first year in Accounter");
}
