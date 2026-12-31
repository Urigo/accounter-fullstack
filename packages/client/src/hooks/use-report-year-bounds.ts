import { useMemo } from 'react';
import {
  includeYears,
  resolveYearBounds,
  useBusinessYearRange,
  type YearBounds,
} from './use-business-year-range.js';

export interface ReportYearBoundsOptions extends Partial<YearBounds> {
  /**
   * Years the report has selected (its year, reference or comparison years, often from the URL):
   * always inside the returned bounds, so the picker lists them.
   */
  keepYears?: readonly (number | null | undefined)[];
}

/**
 * The years a report's year picker offers: the active business's years ({@link useBusinessYearRange},
 * from its first year in Accounter to the current year), with either side overridable, e.g.
 * `maxYear: currentYear + n` for a report that looks into the future (depreciation). The selected
 * years (`keepYears`) are always included: the bounds only limit what the picker offers, so a
 * linked year outside them is honoured rather than silently changed.
 *
 * `minDate` / `maxDate` are the bounds as the first day of their year, for `YearPickerInput`.
 */
export function useReportYearBounds({
  keepYears = [],
  ...overrides
}: ReportYearBoundsOptions = {}): YearBounds & {
  minDate: Date;
  maxDate: Date;
  fetching: boolean;
} {
  const businessYears = useBusinessYearRange();
  const { minYear, maxYear } = includeYears(resolveYearBounds(businessYears, overrides), keepYears);
  const dates = useMemo(
    () => ({ minDate: new Date(minYear, 0, 1), maxDate: new Date(maxYear, 0, 1) }),
    [minYear, maxYear],
  );

  return { minYear, maxYear, ...dates, fetching: businessYears.fetching };
}
