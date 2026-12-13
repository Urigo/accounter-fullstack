import { describe, expect, it } from 'vitest';
import { mapWithLimit } from '../scrapers/map-limit.js';

const tick = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('mapWithLimit', () => {
  it('keeps the order of the results, with at most `limit` calls in flight', async () => {
    let inFlight = 0;
    let most = 0;
    const results = await mapWithLimit([30, 5, 20, 1, 10], 2, async (ms, index) => {
      inFlight++;
      most = Math.max(most, inFlight);
      await tick(ms);
      inFlight--;
      return index;
    });
    expect(results).toEqual([0, 1, 2, 3, 4]);
    expect(most).toBe(2);
  });

  it('rejects with the first failure and starts nothing after it', async () => {
    const started: number[] = [];
    await expect(
      mapWithLimit([1, 2, 3, 4], 1, async item => {
        started.push(item);
        if (item === 2) throw new Error('boom');
        return item;
      }),
    ).rejects.toThrow('boom');
    expect(started).toEqual([1, 2]);
  });

  it('returns an empty list for no items', async () => {
    expect(await mapWithLimit([], 3, async () => 1)).toEqual([]);
  });
});
