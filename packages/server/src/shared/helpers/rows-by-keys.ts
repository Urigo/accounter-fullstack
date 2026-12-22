/**
 * Puts a DataLoader batch's rows in the order of the keys it was asked for. Each key gets the first
 * row whose key matches, or `undefined` when there is none: the same answer as
 * `keys.map(key => rows.find(row => keyOf(row) === key))`, in one pass over the rows rather than
 * one pass per key.
 */
export function rowsByKeys<K, T>(
  keys: readonly K[],
  rows: readonly T[],
  keyOf: (row: T) => K,
): (T | undefined)[] {
  const byKey = new Map<K, T>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!byKey.has(key)) {
      byKey.set(key, row);
    }
  }
  return keys.map(key => byKey.get(key));
}
