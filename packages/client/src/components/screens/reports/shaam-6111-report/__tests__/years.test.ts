import { describe, expect, it } from 'vitest';
import { FALLBACK_MIN_YEAR } from '../../../../../hooks/use-business-year-range.js';
import { getShaam6111AvailableYears } from '../years.js';

describe('getShaam6111AvailableYears', () => {
  it("offers every closed tax year from the business's first year, latest first", () => {
    // closing 2025 during 2026
    const years = getShaam6111AvailableYears({ firstYear: 2020, currentYear: 2026 });
    expect(years[0]).toBe('2025');
    expect(years.at(-1)).toBe('2020');
    expect(years).not.toContain('2026');
  });

  it('starts at the fallback first year when the business has none', () => {
    expect(getShaam6111AvailableYears({ currentYear: 2026 }).at(-1)).toBe(
      String(FALLBACK_MIN_YEAR),
    );
  });

  it('always offers last year, even for a business whose first year is the current one', () => {
    expect(getShaam6111AvailableYears({ firstYear: 2026, currentYear: 2026 })).toEqual(['2025']);
    expect(getShaam6111AvailableYears({ firstYear: 2030, currentYear: 2026 })).toEqual(['2025']);
  });

  it('adds a new year once the previous one ends', () => {
    expect(getShaam6111AvailableYears({ firstYear: 2020, currentYear: 2027 })[0]).toBe('2026');
  });

  it('keeps a year selected through the URL listed', () => {
    expect(
      getShaam6111AvailableYears({ firstYear: 2020, currentYear: 2026, keepYears: ['2026'] }),
    ).toEqual(['2026', '2025', '2024', '2023', '2022', '2021', '2020']);
    expect(
      getShaam6111AvailableYears({ firstYear: 2020, currentYear: 2026, keepYears: ['2025'] }),
    ).toHaveLength(6);
  });

  it('keeps every year in use, report year and comparison year alike, outside the range too', () => {
    const years = getShaam6111AvailableYears({
      firstYear: 2020,
      currentYear: 2026,
      keepYears: ['2025', '2018'],
    });
    expect(years.at(-1)).toBe('2018');
    expect(years).toContain('2025');
    expect(
      getShaam6111AvailableYears({
        firstYear: 2020,
        currentYear: 2026,
        keepYears: ['2026', '2019'],
      }),
    ).toEqual(['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019']);
  });

  it('ignores years that are not set', () => {
    expect(
      getShaam6111AvailableYears({
        firstYear: 2020,
        currentYear: 2026,
        keepYears: [undefined, undefined],
      }),
    ).toHaveLength(6);
  });
});
