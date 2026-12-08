import { UUID_REGEX } from './consts.js';

/**
 * A URL search parameter that should hold a UUID (e.g. `?businessId=`), or `undefined` when it is
 * missing or isn't shaped like one, so a hand-edited or stale link falls back to "nothing
 * selected" instead of reaching the API as an invalid ID.
 */
export function parseUuidParam(value: string | null | undefined): string | undefined {
  return value && UUID_REGEX.test(value) ? value : undefined;
}
