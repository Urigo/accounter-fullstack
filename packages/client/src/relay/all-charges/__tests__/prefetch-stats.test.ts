import { beforeEach, describe, expect, it } from 'vitest';
import {
  notePrefetch,
  noteRowOpened,
  prefetchStats,
  resetPrefetchStats,
} from '../prefetch-stats.js';

const T0 = 1_000_000;

beforeEach(() => {
  resetPrefetchStats();
});

describe('prefetchStats', () => {
  it('has no rates before anything happened', () => {
    expect(prefetchStats()).toEqual({
      prefetched: 0,
      opened: 0,
      openedAfterPrefetch: 0,
      unusedPrefetches: 0,
      hitRate: null,
      wasteRate: null,
      medianHeadStartMs: null,
    });
  });

  it('counts an opening as a hit when the row was prefetched a moment before', () => {
    notePrefetch('charge-1', T0);
    noteRowOpened('charge-1', T0 + 400);

    expect(prefetchStats()).toMatchObject({
      prefetched: 1,
      opened: 1,
      openedAfterPrefetch: 1,
      unusedPrefetches: 0,
      hitRate: 1,
      wasteRate: 0,
    });
  });

  it('counts a prefetch as unused while its row has not been opened', () => {
    notePrefetch('charge-1', T0);
    notePrefetch('charge-2', T0);
    notePrefetch('charge-3', T0);
    noteRowOpened('charge-2', T0 + 400);

    expect(prefetchStats()).toMatchObject({ unusedPrefetches: 2, hitRate: 1 });
    expect(prefetchStats().wasteRate).toBeCloseTo(2 / 3);
  });

  it('counts an opening with no prefetch as a miss', () => {
    notePrefetch('charge-1', T0);
    noteRowOpened('charge-2', T0 + 400);

    expect(prefetchStats()).toMatchObject({ opened: 1, openedAfterPrefetch: 0, hitRate: 0 });
  });

  it('does not count a prefetch too old for the row to use as it is', () => {
    notePrefetch('charge-1', T0);
    // The row asks the server again after 30 seconds, so this prefetch saved nothing.
    noteRowOpened('charge-1', T0 + 31_000);

    expect(prefetchStats()).toMatchObject({ openedAfterPrefetch: 0, unusedPrefetches: 1 });
  });

  it('uses a prefetch once', () => {
    notePrefetch('charge-1', T0);
    noteRowOpened('charge-1', T0 + 400);
    // Closed and opened again: the details are in the store, but not thanks to a new prefetch.
    noteRowOpened('charge-1', T0 + 2_000);

    expect(prefetchStats()).toMatchObject({ opened: 2, openedAfterPrefetch: 1, hitRate: 0.5 });
  });

  it('reports how far ahead of the opening the prefetches started', () => {
    for (const [index, headStart] of [40, 900, 300].entries()) {
      notePrefetch(`charge-${index}`, T0);
      noteRowOpened(`charge-${index}`, T0 + headStart);
    }
    expect(prefetchStats().medianHeadStartMs).toBe(300);

    notePrefetch('charge-9', T0);
    noteRowOpened('charge-9', T0 + 500);
    expect(prefetchStats().medianHeadStartMs).toBe(400);
  });

  it('is what the console command returns', () => {
    notePrefetch('charge-1', T0);
    expect(window.accounterPrefetchStats?.()).toEqual(prefetchStats());
  });
});
