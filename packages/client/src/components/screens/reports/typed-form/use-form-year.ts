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

type Copy = { readonly finalizedAt?: unknown } | null | undefined;

/**
 * Which copy of a year's form to show. A finalized year shows the stored one, which is what was
 * filed; the draft, as computed now, is there to compare it with. The stored copy alone says that
 * the year is final too: it can be read when the draft cannot be computed.
 */
export function useFormVersion(
  year: number,
  draft: Copy,
  finalCopy: Copy,
): { finalized: boolean; view: FormVersion; chooseVersion: (version: FormVersion) => void } {
  const [chosen, setChosen] = useState<{ year: number; version: FormVersion }>();
  const finalized = draft?.finalizedAt != null || finalCopy != null;
  const draftChosen = !!draft && chosen?.year === year && chosen.version === 'DRAFT';
  const chooseVersion = useCallback((version: FormVersion) => setChosen({ year, version }), [year]);
  return { finalized, view: finalized && !draftChosen ? 'FINAL' : 'DRAFT', chooseVersion };
}
