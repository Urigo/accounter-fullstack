import { describe, expect, it } from 'vitest';
import { clampToSourceHistory, SOURCE_HISTORY_MONTHS } from '../source-history.js';

const TODAY = new Date(2026, 11, 11);

describe('clampToSourceHistory', () => {
  it('starts a source with a known limit at the earliest day its bank serves, and says so', () => {
    expect(SOURCE_HISTORY_MONTHS.leumi).toBe(36);
    expect(clampToSourceHistory('leumi', new Date(2022, 0, 1), TODAY)).toEqual({
      dateFrom: new Date(2023, 11, 12),
      notice:
        'This bank serves 36 months back at most: read from 2023-12-12 instead of 2022-01-01.',
    });
  });

  it('leaves a range inside the limit alone', () => {
    const dateFrom = new Date(2024, 11, 11);
    expect(clampToSourceHistory('leumi', dateFrom, TODAY)).toEqual({ dateFrom });
  });

  it('leaves a source with no known limit alone, however far back it is asked', () => {
    const dateFrom = new Date(2015, 0, 1);
    expect(clampToSourceHistory('isracard', dateFrom, TODAY)).toEqual({ dateFrom });
  });
});
