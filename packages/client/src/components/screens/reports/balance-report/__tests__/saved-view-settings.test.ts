import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import {
  applySavedView,
  movingRange,
  movingRangesOf,
  savedViewSettings,
} from '../saved-view-settings.js';
import { defaultBalanceReportFilter, type BalanceReportFilter } from '../utils.js';

const date = (value: string) => value as TimelessDateString;
const filterWith = (changes: Partial<BalanceReportFilter>): BalanceReportFilter => ({
  ...defaultBalanceReportFilter(),
  ...changes,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 12));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('saved views of the balance report', () => {
  const fixed = { fromDate: date('2025-02-01'), toDate: date('2025-04-30') };

  it('keeps everything but the dates, and opens on the dates on the screen', () => {
    const saved = filterWith({
      ...fixed,
      period: 'QUARTERLY',
      excludedAccounts: ['a', 'b'],
      compareYearBefore: true,
      dailyBankBalance: true,
    });
    const settings = savedViewSettings(saved, 'none');
    expect(settings).toBe('period=quarterly&notAccounts=a,b&compare=year-before&balances=daily');

    const current = filterWith({
      fromDate: date('2024-01-01'),
      toDate: date('2024-12-31'),
      includedTags: ['other'],
    });
    expect(applySavedView(settings, current)).toEqual({
      ...saved,
      fromDate: current.fromDate,
      toDate: current.toDate,
      businessId: undefined,
    });
  });

  it('keeps chosen dates when asked to', () => {
    const settings = savedViewSettings(filterWith(fixed), 'fixed');
    expect(settings).toBe('from=2025-02-01&to=2025-04-30');
    expect(applySavedView(settings, filterWith({}))).toMatchObject(fixed);
  });

  it('writes down both dates when only one differs from the default', () => {
    const settings = savedViewSettings(filterWith({ fromDate: date('2026-02-01') }), 'fixed');
    expect(settings).toBe('from=2026-02-01&to=2026-06-15');
  });

  it.each(['last-12-months', 'this-year', 'last-3-years'] as const)(
    'saves %s as a range that moves with the calendar',
    key => {
      const settings = savedViewSettings(filterWith(movingRange(key)), key);
      expect(settings).toBe(`range=${key}`);

      vi.setSystemTime(new Date(2027, 1, 3, 12));
      expect(applySavedView(settings, filterWith(fixed))).toMatchObject({
        ...movingRange(key, new Date(2027, 1, 3)),
        toDate: '2027-02-03',
      });
    },
  );

  it('knows which moving ranges the dates are, and that two are the same in December', () => {
    expect(movingRangesOf(fixed)).toEqual([]);
    expect(movingRangesOf(movingRange('this-year'))).toEqual(['this-year']);
    vi.setSystemTime(new Date(2026, 11, 24, 12));
    expect(movingRangesOf(movingRange('this-year'))).toEqual(['last-12-months', 'this-year']);
  });

  it('saves the default report as nothing, and opens it again', () => {
    expect(savedViewSettings(filterWith({}), 'none')).toBe('');
    expect(applySavedView('', filterWith({ excludedTags: ['x'] }))).toEqual({
      ...filterWith({}),
      businessId: undefined,
    });
  });
});
