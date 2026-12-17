export type CacheOptions = {
  /** Seconds an entry lives; 0 or unset keeps it until it is deleted or the cache is cleared */
  stdTTL?: number;
};

/** Expired entries are swept at most this often, on a write, so keys that are never read again go */
const SWEEP_INTERVAL_MS = 60_000;

/**
 * A process-wide key/value cache whose entries expire. Singleton providers keep reference data in
 * it (countries, VAT rates, depreciation categories) and pass it to DataLoader as `cacheMap`, which
 * stores promises in it.
 *
 * Values are stored and returned as they are, not copied: a caller must not mutate what it gets
 * back. The expiry is what brings another server instance's writes into this one, since
 * `clear()` only reaches the instance that calls it.
 */
export function getCacheInstance(options: CacheOptions = {}) {
  const defaultTtlMs = (options.stdTTL ?? 0) * 1000;
  const entries = new Map<string, { value: unknown; expiresAt: number }>();
  let nextSweepAt = Date.now() + SWEEP_INTERVAL_MS;

  function isExpired(entry: { expiresAt: number }, now: number) {
    return entry.expiresAt !== 0 && entry.expiresAt < now;
  }

  return {
    get<T>(key: string): T | undefined {
      const entry = entries.get(key);
      if (!entry) {
        return undefined;
      }
      if (isExpired(entry, Date.now())) {
        entries.delete(key);
        return undefined;
      }
      return entry.value as T;
    },
    /** `ttl` in seconds overrides `stdTTL` for this entry; 0 keeps it until deleted */
    set<T>(key: string, value: T, ttl?: number) {
      const now = Date.now();
      if (now >= nextSweepAt) {
        for (const [entryKey, entry] of entries) {
          if (isExpired(entry, now)) {
            entries.delete(entryKey);
          }
        }
        nextSweepAt = now + SWEEP_INTERVAL_MS;
      }
      const ttlMs = ttl === undefined ? defaultTtlMs : ttl * 1000;
      entries.set(key, { value, expiresAt: ttlMs > 0 ? now + ttlMs : 0 });
      return true;
    },
    delete(key: string) {
      return entries.delete(key);
    },
    clear() {
      entries.clear();
    },
    /** Entries held, expired ones that have not been swept yet included */
    get size() {
      return entries.size;
    },
  };
}
