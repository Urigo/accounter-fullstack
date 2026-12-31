import { FRESH_MS } from '../network.js';

/**
 * Counts of how the prefetch of charge details (`prefetch-on-approach.ts`) is doing, since the
 * page loaded.
 *
 * Its thresholds (how far ahead of the pointer to look, how fast is too fast, how long is a rest)
 * were chosen by reasoning, not from use. These numbers are what use says about them: how many of
 * the rows that were opened had their details asked for ahead of the click, and how many
 * prefetches were for rows nobody opened. Read them in the browser console, after working on the
 * All Charges screen for a while:
 *
 *     accounterPrefetchStats()
 *
 * Nothing is sent anywhere; the counts live in the page and go with it.
 */
export type PrefetchStats = {
  /** Prefetches started. */
  prefetched: number;
  /** Rows opened one at a time (rows opened by expand-all are not counted). */
  opened: number;
  /** Of the opened rows, those whose details a prefetch had asked for in time. */
  openedAfterPrefetch: number;
  /** Prefetches whose row was not opened while they were still fresh. */
  unusedPrefetches: number;
  /** `openedAfterPrefetch / opened`: 1 when every opening found its details asked for already. */
  hitRate: number | null;
  /** `unusedPrefetches / prefetched`: the share of prefetches that bought nothing. */
  wasteRate: number | null;
  /**
   * How long before the row was opened its prefetch had started, for the openings that had one:
   * the median, in milliseconds. A press on the row starts a prefetch too, a few tens of
   * milliseconds before it opens, so a small number here means the approach was rarely seen coming.
   */
  medianHeadStartMs: number | null;
};

let prefetched = 0;
let opened = 0;
let openedAfterPrefetch = 0;
/** When each charge was last prefetched, until its row is opened. */
const pending = new Map<string, number>();
/** The head start of each opening that had a prefetch; the most recent ones. */
let headStarts: number[] = [];
const HEAD_STARTS_KEPT = 500;

/** A prefetch of a charge's details was started. */
export function notePrefetch(chargeId: string, now = Date.now()): void {
  prefetched++;
  pending.set(chargeId, now);
}

/** A row was opened by itself. */
export function noteRowOpened(chargeId: string, now = Date.now()): void {
  opened++;
  const prefetchedAt = pending.get(chargeId);
  // A prefetch older than this is no longer used as it is: the row asks the server again.
  if (prefetchedAt !== undefined && now - prefetchedAt <= FRESH_MS) {
    openedAfterPrefetch++;
    headStarts = [...headStarts.slice(1 - HEAD_STARTS_KEPT), now - prefetchedAt];
  }
  pending.delete(chargeId);
}

export function prefetchStats(): PrefetchStats {
  const unusedPrefetches = prefetched - openedAfterPrefetch;
  return {
    prefetched,
    opened,
    openedAfterPrefetch,
    unusedPrefetches,
    hitRate: opened > 0 ? openedAfterPrefetch / opened : null,
    wasteRate: prefetched > 0 ? unusedPrefetches / prefetched : null,
    medianHeadStartMs: median(headStarts),
  };
}

function median(numbers: number[]): number | null {
  if (numbers.length === 0) {
    return null;
  }
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** For tests. */
export function resetPrefetchStats(): void {
  prefetched = 0;
  opened = 0;
  openedAfterPrefetch = 0;
  pending.clear();
  headStarts = [];
}

declare global {
  interface Window {
    /** How the prefetch of charge details is doing on this page; see `prefetch-stats.ts`. */
    accounterPrefetchStats?: () => PrefetchStats;
  }
}

if (typeof window !== 'undefined') {
  window.accounterPrefetchStats = prefetchStats;
}
