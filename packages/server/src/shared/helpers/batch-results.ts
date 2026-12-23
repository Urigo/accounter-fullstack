/**
 * Helpers for DataLoader batch functions, which get a list of keys, fetch the rows for all of them
 * in one query, and must answer with one result per key, in the order of the keys.
 *
 * Matching rows to keys with `keys.map(key => rows.find(...))` looks at every row for every key.
 * Batches reach thousands of keys (a balance report loads one per charge), and the time grows with
 * keys times rows. These helpers index the rows once, so the time grows with keys plus rows. They
 * return exactly what the `find` and `filter` versions return.
 */

/**
 * For each key, the first row whose `rowKey` equals it, or `undefined` when none does: the same as
 * `keys.map(key => rows.find(row => rowKey(row) === key))`.
 */
export function findByKeys<K, T>(
  keys: readonly K[],
  rows: readonly T[],
  rowKey: (row: T) => unknown,
): (T | undefined)[] {
  const firstRowByKey = new Map<unknown, T>();
  for (const row of rows) {
    const key = rowKey(row);
    if (!firstRowByKey.has(key)) {
      firstRowByKey.set(key, row);
    }
  }
  return keys.map(key => firstRowByKey.get(key));
}

/**
 * For each key, the rows whose `rowKey` equals it, in the order of `rows`: the same as
 * `keys.map(key => rows.filter(row => rowKey(row) === key))`. Every key gets an array of its own,
 * also when a key repeats (a loader with `cache: false` can be asked for one key twice).
 */
export function filterByKeys<K, T>(
  keys: readonly K[],
  rows: readonly T[],
  rowKey: (row: T) => unknown,
): T[][] {
  const rowsByKey = Map.groupBy(rows, rowKey);
  return keys.map(key => [...(rowsByKey.get(key) ?? [])]);
}
