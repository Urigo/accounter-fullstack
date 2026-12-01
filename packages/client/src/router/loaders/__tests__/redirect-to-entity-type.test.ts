import { describe, expect, it } from 'vitest';
import type { FinancialEntityRef } from '../../routes.js';
import { getEntityTypeRedirect, redirectToEntityType } from '../redirect-to-entity-type.js';

const TAX_CATEGORY: FinancialEntityRef = { id: 'entity-1', __typename: 'TaxCategory' };
const LTD: FinancialEntityRef = { id: 'entity-1', __typename: 'LtdFinancialEntity' };
const PERSONAL: FinancialEntityRef = { id: 'entity-1', __typename: 'PersonalFinancialEntity' };

const requestFor = (path: string) => new Request(`http://localhost${path}`);

function thrownBy(run: () => void): Response {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(Response);
    return error as Response;
  }
  throw new Error('Nothing was thrown');
}

/** What the loader throws for a tax category opened as a business, at this path */
const taxCategoryOpenedAs = (path: string) =>
  thrownBy(() => redirectToEntityType(TAX_CATEGORY, 'Business', requestFor(path)));

describe('redirectToEntityType', () => {
  it('does nothing when the entity is of the expected type', () => {
    expect(() =>
      redirectToEntityType(TAX_CATEGORY, 'TaxCategory', requestFor('/tax-categories/entity-1')),
    ).not.toThrow();
    expect(() =>
      redirectToEntityType(LTD, 'Business', requestFor('/businesses/entity-1')),
    ).not.toThrow();
    expect(() =>
      redirectToEntityType(PERSONAL, 'Business', requestFor('/businesses/entity-1')),
    ).not.toThrow();
  });

  it('throws a 302 to the tax category page for a tax category opened as a business', () => {
    const thrown = taxCategoryOpenedAs('/businesses/entity-1');

    expect(thrown.status).toBe(302);
    expect(thrown.headers.get('Location')).toBe('/tax-categories/entity-1');
  });

  it('throws a 302 to the business page for a business opened as a tax category', () => {
    const thrown = thrownBy(() =>
      redirectToEntityType(LTD, 'TaxCategory', requestFor('/tax-categories/entity-1')),
    );

    expect(thrown.status).toBe(302);
    expect(thrown.headers.get('Location')).toBe('/businesses/entity-1');
  });

  // Without it the redirecting URL stays in the history, and Back lands on it again.
  it('replaces the history entry', () => {
    expect(taxCategoryOpenedAs('/businesses/entity-1').headers.has('X-Remix-Replace')).toBe(true);
  });

  it('keeps the tab when the target page has it', () => {
    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=details').headers.get('Location')).toBe(
      '/tax-categories/entity-1?tab=details',
    );
  });

  it('drops the tab when the target page does not have it', () => {
    const toBusiness = thrownBy(() =>
      redirectToEntityType(LTD, 'TaxCategory', requestFor('/tax-categories/entity-1?tab=details')),
    );

    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=contact').headers.get('Location')).toBe(
      '/tax-categories/entity-1',
    );
    expect(toBusiness.headers.get('Location')).toBe('/businesses/entity-1');
  });

  it('drops every other search param', () => {
    const thrown = taxCategoryOpenedAs('/businesses/entity-1?tab=details&chargesFilters=x&page=2');

    expect(thrown.headers.get('Location')).toBe('/tax-categories/entity-1?tab=details');
  });
});

describe('getEntityTypeRedirect', () => {
  it('is null when the entity is of the expected type', () => {
    expect(getEntityTypeRedirect(LTD, 'Business', '?tab=contact')).toBeNull();
  });

  it('is the other page, with the tab kept only when it exists there', () => {
    expect(getEntityTypeRedirect(TAX_CATEGORY, 'Business', '?tab=details')).toBe(
      '/tax-categories/entity-1?tab=details',
    );
    expect(getEntityTypeRedirect(TAX_CATEGORY, 'Business', '?tab=contact')).toBe(
      '/tax-categories/entity-1',
    );
  });
});
