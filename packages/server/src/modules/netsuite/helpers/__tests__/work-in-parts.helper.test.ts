import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workInParts } from '../work-in-parts.helper.js';

describe('workInParts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Does what takes `seconds` each, and says which items were done and how many at a time */
  async function run(items: readonly number[], seconds: number, atOnce?: number) {
    const done: number[] = [];
    let active = 0;
    let most = 0;
    const work = workInParts(items, async item => {
      active += 1;
      most = Math.max(most, active);
      await new Promise(resolve => setTimeout(resolve, seconds * 1000));
      active -= 1;
      done.push(item);
    }, atOnce);
    await vi.runAllTimersAsync();
    await work;
    return { done, most };
  }

  it('does a short list, two at a time', async () => {
    expect(await run([1, 2, 3, 4, 5], 5)).toEqual({ done: [1, 2, 3, 4, 5], most: 2 });
    expect(await run([], 5)).toEqual({ done: [], most: 0 });
  });

  it('starts nothing new after 25 seconds, and finishes what it started', async () => {
    const list = Array.from({ length: 20 }, (_, index) => index);
    expect(await run(list, 10)).toEqual({ done: [0, 1, 2, 3, 4, 5], most: 2 });
  });

  it('does one after the other when asked to', async () => {
    expect(await run([1, 2, 3, 4], 10, 1)).toEqual({ done: [1, 2, 3], most: 1 });
  });

  it('does something each time, however long it takes', async () => {
    expect(await run([1, 2, 3], 60)).toEqual({ done: [1, 2], most: 2 });
  });
});
