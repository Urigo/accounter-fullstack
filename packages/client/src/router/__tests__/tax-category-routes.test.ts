import { describe, expect, it } from 'vitest';
import { ROUTES, TAX_CATEGORY_TABS } from '../routes.js';

describe('ROUTES.TAX_CATEGORIES', () => {
  it('points the list at /tax-categories', () => {
    expect(ROUTES.TAX_CATEGORIES.ROOT).toBe('/tax-categories');
    expect(ROUTES.TAX_CATEGORIES.ALL).toBe('/tax-categories');
  });

  it('builds the detail path from the tax category id', () => {
    expect(ROUTES.TAX_CATEGORIES.DETAIL('tax-category-1')).toBe('/tax-categories/tax-category-1');
  });

  it('adds the charges tab as a search param too', () => {
    expect(ROUTES.TAX_CATEGORIES.DETAIL('tax-category-1', 'charges')).toBe(
      '/tax-categories/tax-category-1?tab=charges',
    );
  });

  it('adds the tab as a search param when one is given', () => {
    expect(ROUTES.TAX_CATEGORIES.DETAIL('tax-category-1', 'details')).toBe(
      '/tax-categories/tax-category-1?tab=details',
    );
  });

  it('builds the full-screen ledger path from the tax category id', () => {
    expect(ROUTES.TAX_CATEGORIES.DETAIL_LEDGER('tax-category-1')).toBe(
      '/tax-categories/tax-category-1/ledger',
    );
  });

  it('lists the details, charges, ledger, balance and businesses tabs', () => {
    expect(TAX_CATEGORY_TABS).toEqual(['details', 'charges', 'ledger', 'balance', 'businesses']);
  });
});
