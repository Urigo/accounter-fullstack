/**
 * URL query param holding a "used in year" filter: only what is in use in that calendar year. The
 * tax categories and classification screens read it, and the annual audit links to them with it set.
 */
export const USED_IN_YEAR_PARAM = 'usedInYear';

/**
 * Reads the "used in year" filter from the URL. It comes from a pasted link, so anything that is not
 * a calendar year reads as no filter.
 */
export function parseUsedInYear(params: URLSearchParams): number | undefined {
  const raw = params.get(USED_IN_YEAR_PARAM);
  if (!raw || !/^\d{1,4}$/.test(raw)) {
    return undefined;
  }
  const year = Number(raw);
  return year >= 1 ? year : undefined;
}

/**
 * Sets the "used in year" filter on a copy of the URL params, or removes it for `undefined`.
 */
export function withUsedInYear(params: URLSearchParams, year: number | undefined): URLSearchParams {
  const next = new URLSearchParams(params);
  if (year == null) {
    next.delete(USED_IN_YEAR_PARAM);
  } else {
    next.set(USED_IN_YEAR_PARAM, String(year));
  }
  return next;
}
