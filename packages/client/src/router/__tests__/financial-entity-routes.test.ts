import { describe, expect, it } from 'vitest';
import { getFinancialEntityHref, ROUTES } from '../routes.js';

describe('getFinancialEntityHref', () => {
  it('sends a tax category to its own page', () => {
    expect(getFinancialEntityHref({ id: 'entity-1', __typename: 'TaxCategory' })).toBe(
      '/tax-categories/entity-1',
    );
  });

  it.each(['LtdFinancialEntity', 'PersonalFinancialEntity', undefined] as const)(
    'sends %s to the business page',
    __typename => {
      expect(getFinancialEntityHref({ id: 'entity-1', __typename })).toBe('/businesses/entity-1');
    },
  );

  it('is what ROUTES.FINANCIAL_ENTITIES.DETAIL builds', () => {
    expect(ROUTES.FINANCIAL_ENTITIES.DETAIL({ id: 'entity-1', __typename: 'TaxCategory' })).toBe(
      '/tax-categories/entity-1',
    );
  });
});
