import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  isYearEndEstimate,
  latestKnownDate,
  yearEndRecordDescription,
} from '../year-end-estimate.helper.js';

const YEAR_END = '2024-12-31' as TimelessDateString;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a year-end entry', () => {
  it.each(['2024-09-15T10:00:00Z', '2024-12-31T10:00:00Z'])(
    'is an estimate on %s, and its records say so',
    now => {
      vi.setSystemTime(new Date(now));
      expect(isYearEndEstimate(YEAR_END)).toBe(true);
      expect(latestKnownDate(YEAR_END)).toBe(now.slice(0, 10));
      expect(yearEndRecordDescription('Tax expenses for 2024', YEAR_END)).toBe(
        '(estimate) Tax expenses for 2024',
      );
    },
  );

  it('is final from the day after, at the values of the date', () => {
    vi.setSystemTime(new Date('2025-01-01T10:00:00Z'));
    expect(isYearEndEstimate(YEAR_END)).toBe(false);
    expect(latestKnownDate(YEAR_END)).toBe(YEAR_END);
    expect(yearEndRecordDescription('Tax expenses for 2024', YEAR_END)).toBe(
      'Tax expenses for 2024',
    );
  });
});
