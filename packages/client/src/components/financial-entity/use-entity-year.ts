import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TimelessDateString } from '@/helpers/index.js';
import {
  resolveYearBounds,
  useBusinessYearRange,
  type YearBounds,
} from '@/hooks/use-business-year-range.js';

const YEAR_PARAM = 'year';
const ALL_YEARS = 'all';

/**
 * The years a `?year=` may name: anything outside is a typo, not a view. Not the picker's bounds,
 * which are the business's years (see {@link useEntityYear}).
 */
const MIN_URL_YEAR = 1900;
const MAX_URL_YEAR = 2999;

/** A calendar year, or every year */
export type EntityYear = number | typeof ALL_YEARS;

export interface EntityYearRange {
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
}

/** The first and last day of the calendar year, or null for all years */
export function getEntityYearRange(year: EntityYear): EntityYearRange | null {
  return year === ALL_YEARS
    ? null
    : {
        fromDate: `${year}-01-01` as TimelessDateString,
        toDate: `${year}-12-31` as TimelessDateString,
      };
}

function parseYear(value: string | null): EntityYear | null {
  if (value === ALL_YEARS) {
    return ALL_YEARS;
  }
  if (value === null || !/^\d{4}$/.test(value)) {
    return null;
  }
  const year = Number(value);
  return year >= MIN_URL_YEAR && year <= MAX_URL_YEAR ? year : null;
}

/** Overrides of the business's default year range: either side, or both */
export type EntityYearOptions = Partial<YearBounds>;

/**
 * Year filter of an entity detail page, kept in the `?year=YYYY|all` search param so a view is
 * linkable. A missing or invalid value resolves to `defaultYear` without rewriting the URL.
 *
 * The years offered run from the business's first year to the current one
 * ({@link useBusinessYearRange}); `options` replaces either side, e.g. `maxYear: currentYear + 5`
 * for a view of the future. A numeric `defaultYear` is clamped into that range.
 *
 * A `?year=` outside the range is still honoured, so a linked view never silently changes and
 * history from before the business's first year stays reachable. The returned `minYear` /
 * `maxYear` are widened to include it while it is selected, so the picker lists it: they are the
 * bounds to hand to {@link EntityYearFilter}.
 *
 * `range` is the year's first and last day, or null for all years.
 * `setYear` only touches `year`: other search params (`tab` included) and the pathname are kept, so
 * the screen's loader is not revalidated, and it replaces the history entry, as filters do.
 *
 * `setYear` changes identity whenever the search params change, so don't use it as a stable
 * dependency of an effect.
 */
export function useEntityYear(
  defaultYear: EntityYear,
  options: EntityYearOptions = {},
): {
  year: EntityYear;
  setYear: (year: EntityYear) => void;
  range: EntityYearRange | null;
  minYear: number;
  maxYear: number;
} {
  const [searchParams, setSearchParams] = useSearchParams();
  const businessYears = useBusinessYearRange();

  const { minYear, maxYear } = resolveYearBounds(businessYears, options);

  const year =
    parseYear(searchParams.get(YEAR_PARAM)) ??
    (defaultYear === ALL_YEARS ? ALL_YEARS : clampYear(defaultYear, minYear, maxYear));
  const range = useMemo(() => getEntityYearRange(year), [year]);

  const setYear = useCallback(
    (next: EntityYear) => {
      setSearchParams(
        current => {
          const params = new URLSearchParams(current);
          params.set(YEAR_PARAM, String(next));
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  return {
    year,
    setYear,
    range,
    minYear: year === ALL_YEARS ? minYear : Math.min(minYear, year),
    maxYear: year === ALL_YEARS ? maxYear : Math.max(maxYear, year),
  };
}

/** `year`, moved to the nearest end of `[minYear, maxYear]` when it is outside */
/**
 * The year range a tab will show, read from the URL alone, for a prefetch: what `useEntityYear`
 * returns, except that a calendar-year default is not clamped to the business's years, which are
 * not loaded before the tab is. Where the clamp would move it (a business that starts after this
 * year), the prefetch fetches a year the tab then does not show: one request too many, no more.
 */
export function entityYearRangeFromUrl(
  searchParams: URLSearchParams,
  defaultYear: EntityYear,
): EntityYearRange | null {
  return getEntityYearRange(parseYear(searchParams.get(YEAR_PARAM)) ?? defaultYear);
}

export function clampYear(year: number, minYear: number, maxYear: number): number {
  return Math.min(Math.max(year, minYear), maxYear);
}
