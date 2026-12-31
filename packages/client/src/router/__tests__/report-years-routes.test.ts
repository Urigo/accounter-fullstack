import { describe, expect, it } from 'vitest';
import { getReportYearsSearchParams, ROUTES } from '../routes.js';

describe('getReportYearsSearchParams', () => {
  it('sets the year and repeats the reference year, skipping the report year itself', () => {
    expect(getReportYearsSearchParams(2024, [2022, 2024, 2023]).toString()).toBe(
      'year=2024&referenceYear=2022&referenceYear=2023',
    );
  });

  it('is empty without a year or reference years', () => {
    expect(getReportYearsSearchParams().size).toBe(0);
  });
});

describe.each([
  ['PROFIT_AND_LOSS', ROUTES.REPORTS.PROFIT_AND_LOSS, '/reports/profit-and-loss'],
  ['TAX', ROUTES.REPORTS.TAX, '/reports/tax'],
] as const)('ROUTES.REPORTS.%s', (_name, route, path) => {
  it('has no search params without years', () => {
    expect(route()).toBe(path);
  });

  it('puts the report year and the reference years in the search params', () => {
    expect(route(2024, [2022, 2023])).toBe(`${path}?year=2024&referenceYear=2022&referenceYear=2023`);
  });

  it('keeps reference years without a report year', () => {
    expect(route(undefined, [2022])).toBe(`${path}?referenceYear=2022`);
  });
});
