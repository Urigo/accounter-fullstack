import { describe, expect, it } from 'vitest';
import { laterYearCandidates, laterYearsVariables } from '../start-settings.js';

describe('the years a start can copy from', () => {
  it('asks about the years after the one shown, up to the current year, the nearest six', () => {
    expect(laterYearCandidates(2024, 2026)).toEqual([2025, 2026]);
    expect(laterYearCandidates(2026, 2026)).toEqual([]);
    expect(laterYearCandidates(2027, 2026)).toEqual([]);
    expect(laterYearCandidates(2015, 2026)).toEqual([2016, 2017, 2018, 2019, 2020, 2021]);
  });

  it('switches off the slots that have no year', () => {
    expect(laterYearsVariables(2024, [2025, 2026])).toEqual({
      y1: 2025,
      y2: 2026,
      y3: 2024,
      y4: 2024,
      y5: 2024,
      y6: 2024,
      w2: true,
      w3: false,
      w4: false,
      w5: false,
      w6: false,
    });
  });
});
