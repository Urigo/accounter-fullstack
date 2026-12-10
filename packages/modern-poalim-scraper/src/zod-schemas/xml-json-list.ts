import { z } from 'zod';

/**
 * A repeated element of the "mytrade" API, whose JSON is converted from XML (hence the `-` prefix
 * on attribute keys). In that conversion an element that occurs once can arrive as a lone object
 * instead of a one-item array, and an element that does not occur is left out altogether, or (to
 * be safe) comes as `null` or as the empty string of an empty element. All of them become an
 * array: a missing, `null` or `''` value is `[]` and a lone object is wrapped.
 */
export function toXmlList(value: unknown): unknown[] {
  if (value == null || value === '') return [];
  return Array.isArray(value) ? value : [value];
}

/** `toXmlList` as a schema: the items are then checked against `item`. */
export function xmlJsonList<T extends z.ZodType>(item: T) {
  return z.preprocess(toXmlList, z.array(item));
}
