import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  includeYears,
  listYearsLatestFirst,
  useBusinessYearRange,
} from '../../../../hooks/use-business-year-range.js';
import { resolveStatementsYear } from '../financial-statements/years.js';

/** The tax year of a form's screen, which lives in the URL (`?year=`), and the years to choose from */
export function useFormYear(): {
  year: number;
  years: number[];
  chooseYear: (year: number) => void;
} {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const yearParam = searchParams.get('year');
  const { minYear: firstYear } = useBusinessYearRange();
  const year = resolveStatementsYear(yearParam);

  const chooseYear = useCallback(
    (next: number) => void navigate({ search: `?year=${next}` }, { replace: true }),
    [navigate],
  );
  // A missing or invalid `?year=` falls back to a year: show it in the URL
  useEffect(() => {
    if (yearParam !== String(year)) {
      chooseYear(year);
    }
  }, [yearParam, year, chooseYear]);

  const years = useMemo(() => {
    const current = new Date().getFullYear();
    return listYearsLatestFirst(
      includeYears({ minYear: Math.min(firstYear, current), maxYear: current }, [year]),
    );
  }, [firstYear, year]);
  return { year, years, chooseYear };
}

export type FormVersion = 'DRAFT' | 'FINAL';

/**
 * Which copy of a year's form to show. A finalized year has two: the stored one, and the draft as
 * computed now. The stored one is shown first unless the draft has moved on from it; the person's
 * choice wins.
 */
export function useFormVersion(
  year: number,
  draft:
    | { readonly finalizedAt?: unknown; readonly differsFromFinal?: boolean | null }
    | null
    | undefined,
): { view: FormVersion; chooseVersion: (version: FormVersion) => void } {
  const [chosen, setChosen] = useState<{ year: number; version: FormVersion }>();
  const finalized = draft?.finalizedAt != null;
  const byDefault = finalized && draft?.differsFromFinal !== true ? 'FINAL' : 'DRAFT';
  const wanted = chosen?.year === year ? chosen.version : byDefault;
  const chooseVersion = useCallback((version: FormVersion) => setChosen({ year, version }), [year]);
  return { view: finalized ? wanted : 'DRAFT', chooseVersion };
}
