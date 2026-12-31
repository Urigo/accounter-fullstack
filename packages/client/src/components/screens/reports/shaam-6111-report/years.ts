import { FALLBACK_MIN_YEAR } from '../../../../hooks/use-business-year-range.js';

export interface Shaam6111YearsOptions {
  /**
   * The business's first year (`useBusinessYearRange().minYear`). Pulled back to last year when it
   * is later, so the latest closed year is always offered.
   */
  firstYear?: number;
  currentYear?: number;
  /** Years already in use (the report year and the comparison year, e.g. from the URL) */
  keepYears?: Array<string | undefined>;
}

/**
 * Tax years the report can be generated for, latest first: every closed year (up to last year) of
 * the business, so a new year shows up as soon as it ends. Years already in use stay listed even
 * outside that range, so their selects never render blank.
 */
export function getShaam6111AvailableYears({
  firstYear = FALLBACK_MIN_YEAR,
  currentYear = new Date().getFullYear(),
  keepYears = [],
}: Shaam6111YearsOptions = {}): string[] {
  const lastClosedYear = currentYear - 1;
  const years: string[] = [];
  for (let year = lastClosedYear; year >= Math.min(firstYear, lastClosedYear); year--) {
    years.push(String(year));
  }
  for (const year of keepYears) {
    if (year && !years.includes(year)) {
      years.push(year);
    }
  }
  return years.sort((a, b) => Number(b) - Number(a));
}
