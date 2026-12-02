import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TimelessDateString } from '@/helpers/index.js';

const YEAR_PARAM = 'year';
const ALL_YEARS = 'all';

/** The years a `?year=` may name: anything outside is a typo, not a view */
export const MIN_ENTITY_YEAR = 1900;
export const MAX_ENTITY_YEAR = 2999;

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
  return year >= MIN_ENTITY_YEAR && year <= MAX_ENTITY_YEAR ? year : null;
}

/**
 * Year filter of an entity detail page, kept in the `?year=YYYY|all` search param so a view is
 * linkable. A missing or invalid value resolves to `defaultYear` without rewriting the URL.
 *
 * `range` is the year's first and last day, or null for all years.
 * `setYear` only touches `year`: other search params (`tab` included) and the pathname are kept, so
 * the screen's loader is not revalidated, and it replaces the history entry, as filters do.
 *
 * `setYear` changes identity whenever the search params change, so don't use it as a stable
 * dependency of an effect.
 */
export function useEntityYear(defaultYear: EntityYear): {
  year: EntityYear;
  setYear: (year: EntityYear) => void;
  range: EntityYearRange | null;
} {
  const [searchParams, setSearchParams] = useSearchParams();

  const year = parseYear(searchParams.get(YEAR_PARAM)) ?? defaultYear;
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

  return { year, setYear, range };
}
