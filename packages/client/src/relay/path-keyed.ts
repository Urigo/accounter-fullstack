/**
 * Objects that Relay must not file under their `id`.
 *
 * Relay's store keeps one record per `id`, on the understanding that an id names one object. The
 * API breaks that in one place the client reads: `LedgerValidation.differences` lists what a
 * charge's ledger records would become if they were generated again, and gives each row the id of
 * the stored record it would replace (and every brand-new row the same all-zero id). Filed by id,
 * a difference would overwrite the stored record it is compared with.
 *
 * So a selection of such objects asks for this alias, and the store files an object that carries
 * it by its place in its parent instead (`getDataID` in `environment.tsx`). The object keeps its
 * `id` field as the server sent it, which is what the ledger table matches the two lists by.
 */
export const PATH_KEYED_ALIAS = 'relayKeyedByPath';

/**
 * The lists whose items are filed that way, each as the names of the fields that lead to it, from
 * any depth: `['validate', 'differences']` is a `differences` field directly inside a `validate`.
 */
export const PATH_KEYED_LISTS: readonly (readonly string[])[] = [['validate', 'differences']];

/** The id Relay files an object under, or undefined to file it by its place in its parent. */
export function getDataID(value: Record<string, unknown>): unknown {
  return value[PATH_KEYED_ALIAS] == null ? value.id : undefined;
}
