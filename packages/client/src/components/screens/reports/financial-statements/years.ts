// Nothing is imported here: the route loader reads this module before the screen's code is in.

/** The years the server keeps financial statements for. */
export const MIN_STATEMENTS_YEAR = 1990;
export const MAX_STATEMENTS_YEAR = 2100;

/**
 * The year the screen shows: the URL's `?year=` when it is a year statements are kept for,
 * otherwise the year the annual audit is closing, the previous one.
 */
export function resolveStatementsYear(yearParam: string | null, today: Date = new Date()): number {
  if (yearParam && /^\d{4}$/.test(yearParam)) {
    const year = Number.parseInt(yearParam, 10);
    if (year >= MIN_STATEMENTS_YEAR && year <= MAX_STATEMENTS_YEAR) {
      return year;
    }
  }
  return today.getFullYear() - 1;
}
