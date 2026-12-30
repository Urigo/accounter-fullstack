/**
 * The address of a report: a path, and in the query only what differs from the default report, so
 * that a link stays short and follows the user's settings. Each report decides what goes in.
 */

/** `?business=`: a business of the user other than the admin business. */
export const REPORT_BUSINESS_PARAM = 'business';

/** What a parameter holds. One with no value, or an empty list, is left out of the address. */
type ReportParam = string | readonly string[] | false | null | undefined;

/** The address with these parameters, in this order. */
export function reportHref(path: string, params: Readonly<Record<string, ReportParam>>): string {
  const query = Object.entries(params).flatMap(([name, value]) => {
    if (value == null || value === false || (typeof value === 'object' && value.length === 0)) {
      return [];
    }
    const text = typeof value === 'object' ? value.join(',') : value;
    // Commas between ids stay as they are, which keeps the address readable.
    return [`${name}=${encodeURIComponent(text).replaceAll('%2C', ',')}`];
  });
  return query.length > 0 ? `${path}?${query.join('&')}` : path;
}

/** The ids a parameter lists. */
export const readIdsParam = (searchParams: URLSearchParams, name: string): string[] =>
  searchParams.get(name)?.split(',').filter(Boolean) ?? [];

/**
 * The filter of an old link, which had all of it as JSON in one parameter, encoded once more than
 * the address needs. Null when the parameter does not hold a filter.
 */
export function readLegacyReportFilter(param: string): Record<string, unknown> | null {
  try {
    const filter: unknown = JSON.parse(decodeURIComponent(param));
    return filter && typeof filter === 'object' ? (filter as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
