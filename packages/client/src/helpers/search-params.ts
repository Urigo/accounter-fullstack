import { UUID_REGEX } from './consts.js';

/**
 * A URL search parameter that should hold a UUID (e.g. `?businessId=`), or `undefined` when it is
 * missing or isn't shaped like one, so a hand-edited or stale link falls back to "nothing
 * selected" instead of reaching the API as an invalid ID.
 */
export function parseUuidParam(value: string | null | undefined): string | undefined {
  return value && UUID_REGEX.test(value) ? value : undefined;
}

const YEAR_PARAM_REGEX = /^(19|20)\d{2}$/;

/**
 * A URL search parameter that should hold a year (e.g. `?year=2024`), or `undefined` when it is
 * missing or isn't a plausible year, so a hand-edited or stale link falls back to the screen's
 * default year.
 */
export function parseYearSearchParam(value: string | null | undefined): number | undefined {
  return value && YEAR_PARAM_REGEX.test(value) ? Number(value) : undefined;
}

/**
 * The values of a repeated URL search parameter that holds years (e.g.
 * `?referenceYear=2022&referenceYear=2023`, read with `searchParams.getAll`): the plausible years
 * among them, deduplicated and in ascending order. Anything else is dropped.
 */
export function parseYearListSearchParam(values: Iterable<string>): number[] {
  const years = new Set<number>();
  for (const value of values) {
    const year = parseYearSearchParam(value);
    if (year !== undefined) {
      years.add(year);
    }
  }
  return [...years].sort((a, b) => a - b);
}
