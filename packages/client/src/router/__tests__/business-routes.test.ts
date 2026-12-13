import { describe, expect, it } from 'vitest';
import { businessesPageFilterSchema } from '../../components/businesses/businesses-filters/schema.js';
import { decodeFilters, ROUTES } from '../routes.js';

describe('ROUTES.BUSINESSES.FILTERED', () => {
  const taxCategoryId = '2f4c1c1e-7a4b-4a53-9a43-5d1c5e0c9b11';

  const parse = (href: string) => {
    const url = new URL(href, 'http://localhost');
    return {
      pathname: url.pathname,
      filter: decodeFilters(url.searchParams.get('businessesFilters'), businessesPageFilterSchema),
    };
  };

  it('points at the businesses directory with the filter in the businessesFilters param', () => {
    const href = ROUTES.BUSINESSES.FILTERED({ taxCategoryIds: [taxCategoryId] });

    expect(href.startsWith('/businesses?businessesFilters=')).toBe(true);
  });

  it('round-trips through decodeFilters with the businesses page schema', () => {
    const { pathname, filter } = parse(
      ROUTES.BUSINESSES.FILTERED({ taxCategoryIds: [taxCategoryId] }),
    );

    expect(pathname).toBe('/businesses');
    expect(filter).toEqual({ taxCategoryIds: [taxCategoryId] });
  });

  it('round-trips the other filter fields too', () => {
    const { filter } = parse(
      ROUTES.BUSINESSES.FILTERED({ name: 'Acme', isActive: false, sortCodes: [880] }),
    );

    expect(filter).toEqual({ name: 'Acme', isActive: false, sortCodes: [880] });
  });

  it('is the plain directory path for an empty filter', () => {
    expect(ROUTES.BUSINESSES.FILTERED({})).toBe('/businesses');
  });
});
