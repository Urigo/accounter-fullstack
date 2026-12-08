import { describe, expect, it } from 'vitest';
import { clampForeignTransactionsStart } from '../hapoalim-foreign-transactions-window.js';

const today = new Date(2026, 11, 8);

describe('clampForeignTransactionsStart', () => {
  it('keeps a start within the last 12 months', () => {
    const start = new Date(2026, 0, 15);
    expect(clampForeignTransactionsStart(start, today)).toEqual({ startDate: start });
  });

  it('keeps a start of exactly 12 months ago', () => {
    const start = new Date(2025, 11, 8);
    expect(clampForeignTransactionsStart(start, today)).toEqual({ startDate: start });
  });

  it('moves an earlier start up to 12 months ago, and says from where', () => {
    const start = new Date(2025, 10, 9);
    expect(clampForeignTransactionsStart(start, today)).toEqual({
      startDate: new Date(2025, 11, 8),
      clampedFrom: start,
    });
  });

  it('handles the turn of the year', () => {
    expect(
      clampForeignTransactionsStart(new Date(2019, 0, 1), new Date(2027, 0, 31)).startDate,
    ).toEqual(new Date(2026, 0, 31));
  });
});
