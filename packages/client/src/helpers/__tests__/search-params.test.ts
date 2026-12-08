import { describe, expect, it } from 'vitest';
import {
  parseUuidParam,
  parseYearListSearchParam,
  parseYearSearchParam,
} from '../search-params.js';

describe('parseUuidParam', () => {
  it('returns a UUID as is, in either case', () => {
    expect(parseUuidParam('6a20aa69-57ff-446e-8d6a-1e96d095e988')).toBe(
      '6a20aa69-57ff-446e-8d6a-1e96d095e988',
    );
    expect(parseUuidParam('6A20AA69-57FF-446E-8D6A-1E96D095E988')).toBe(
      '6A20AA69-57FF-446E-8D6A-1E96D095E988',
    );
  });

  it('ignores a missing or empty parameter', () => {
    expect(parseUuidParam(null)).toBeUndefined();
    expect(parseUuidParam(undefined)).toBeUndefined();
    expect(parseUuidParam('')).toBeUndefined();
  });

  it('ignores a value that is not shaped like a UUID', () => {
    expect(parseUuidParam('not-a-uuid')).toBeUndefined();
    expect(parseUuidParam('6a20aa69-57ff-446e-8d6a-1e96d095e98')).toBeUndefined();
    expect(parseUuidParam('6a20aa69-57ff-446e-8d6a-1e96d095e988x')).toBeUndefined();
    expect(parseUuidParam(' 6a20aa69-57ff-446e-8d6a-1e96d095e988')).toBeUndefined();
  });
});

describe('parseYearSearchParam', () => {
  it('returns a plausible year as a number', () => {
    expect(parseYearSearchParam('2024')).toBe(2024);
    expect(parseYearSearchParam('1999')).toBe(1999);
  });

  it('ignores a missing, empty or implausible value', () => {
    expect(parseYearSearchParam(null)).toBeUndefined();
    expect(parseYearSearchParam(undefined)).toBeUndefined();
    expect(parseYearSearchParam('')).toBeUndefined();
    expect(parseYearSearchParam('24')).toBeUndefined();
    expect(parseYearSearchParam('3024')).toBeUndefined();
    expect(parseYearSearchParam('2024x')).toBeUndefined();
    expect(parseYearSearchParam(' 2024')).toBeUndefined();
  });
});

describe('parseYearListSearchParam', () => {
  it('returns the years, deduplicated and sorted', () => {
    expect(parseYearListSearchParam(['2023', '2021', '2023', '2022'])).toEqual([2021, 2022, 2023]);
  });

  it('drops values that are not plausible years', () => {
    expect(parseYearListSearchParam(['2023', 'abc', '', '3000', '2021'])).toEqual([2021, 2023]);
  });

  it('returns an empty list when there are no values', () => {
    expect(parseYearListSearchParam([])).toEqual([]);
    expect(parseYearListSearchParam(new URLSearchParams('year=2024').getAll('referenceYear'))).toEqual(
      [],
    );
  });
});
