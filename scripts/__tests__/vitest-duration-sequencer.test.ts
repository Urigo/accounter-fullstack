import { describe, expect, it } from 'vitest';
import {
  partitionByWeight,
  readDurations,
  specificationKey,
  weighKeys,
} from '../vitest-duration-sequencer.js';
import { moduleCost } from '../vitest-durations-reporter.js';

const items = (weights: number[]) =>
  weights.map((weight, i) => ({ key: `file-${String(i).padStart(3, '0')}`, weight, item: i }));

describe('partitionByWeight', () => {
  it('puts every item in exactly one part', () => {
    const input = items(Array.from({ length: 200 }, (_, i) => (i * 37) % 101));
    const parts = partitionByWeight(input, 4);
    const all = parts.flat().sort((a, b) => a - b);
    expect(all).toEqual(input.map(({ item }) => item));
  });

  it('gives the same split whatever order the items come in', () => {
    const input = items([5, 1, 9, 3, 3, 7, 2, 8, 6, 4, 0, 0]);
    const reversed = [...input].reverse();
    expect(partitionByWeight(reversed, 3)).toEqual(partitionByWeight(input, 3));
  });

  it('keeps the parts within one item of each other', () => {
    const weights = [4200, 1700, 1100, 1100, 900, ...Array.from({ length: 300 }, (_, i) => 50 + (i % 40))];
    const parts = partitionByWeight(items(weights), 4);
    const totals = parts.map(part => part.reduce((sum, i) => sum + weights[i]!, 0));
    expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(Math.max(...weights));
  });

  it('leaves extra parts empty when there are fewer items than parts', () => {
    expect(partitionByWeight(items([3, 1]), 4)).toEqual([[0], [1], [], []]);
  });
});

describe('weighKeys', () => {
  it('weighs a file with no record as the median of the recorded ones', () => {
    expect(weighKeys(['a', 'b', 'c', 'new'], { a: 10, b: 30, c: 20 })).toEqual([10, 30, 20, 20]);
  });

  it('weighs every file the same when nothing is recorded', () => {
    expect(weighKeys(['a', 'b'], {})).toEqual([1000, 1000]);
  });
});

describe('the recorded durations', () => {
  it('can be read, and are keyed the way the sequencer looks them up', () => {
    const root = new URL('../..', import.meta.url).pathname;
    const durations = readDurations(root);
    const keys = Object.keys(durations);
    expect(keys.length).toBeGreaterThan(0);
    const own = specificationKey(
      root,
      'unit',
      new URL('vitest-duration-sequencer.test.ts', import.meta.url).pathname,
    );
    expect(own).toBe('unit:scripts/__tests__/vitest-duration-sequencer.test.ts');
    expect(keys.every(key => /^[a-z-]+:[^:]+$/.test(key))).toBe(true);
  });
});

describe('moduleCost', () => {
  it('counts every part of a file’s time, its imports included', () => {
    const diagnostic = {
      environmentSetupDuration: 10.4,
      prepareDuration: 20,
      setupDuration: 30,
      collectDuration: 400,
      duration: 40,
    } as Parameters<typeof moduleCost>[0];
    expect(moduleCost(diagnostic)).toBe(500);
  });
});
