import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { changedSpreadYears, lockedSpreadYears } from '../spread-lock.helper.js';

const LOCK = '2030-12-31' as TimelessDateString;

describe('changedSpreadYears', () => {
  it('finds the years added, removed or given another amount', () => {
    expect(
      changedSpreadYears(
        [{ year: '2030-12-31', amount: '100' }, { year: '2031-01-01' }],
        [{ year: '2030-06-30', amount: 100 }, { year: '2032-12-31' }],
      ),
    ).toEqual(['2031', '2032']);
    expect(changedSpreadYears([{ year: '2030-12-31', amount: '100' }], [{ year: '2030-01-01', amount: 200 }])).toEqual(['2030']);
  });

  it('finds none when the spread is sent again as it is', () => {
    expect(changedSpreadYears([{ year: '2030-12-31', amount: null }], [{ year: '2030-12-31' }])).toEqual([]);
  });
});

describe('lockedSpreadYears', () => {
  it('refuses a change into a locked year', () => {
    expect(lockedSpreadYears([], [{ year: '2030-12-31' }], LOCK)).toEqual(['2030']);
  });

  it('lets an open year change, and an unchanged locked year stay', () => {
    expect(
      lockedSpreadYears(
        [{ year: '2030-12-31', amount: '50' }],
        [{ year: '2030-12-31', amount: 50 }, { year: '2031-12-31' }],
        LOCK,
      ),
    ).toEqual([]);
  });

  it('refuses nothing without a lock', () => {
    expect(lockedSpreadYears([], [{ year: '2030-12-31' }], null)).toEqual([]);
  });
});
