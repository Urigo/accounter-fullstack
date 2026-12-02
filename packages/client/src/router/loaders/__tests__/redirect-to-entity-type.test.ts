import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinancialEntityRef } from '../../routes.js';
import { getEntityTypeRedirect, redirectToEntityType } from '../redirect-to-entity-type.js';

const { isUrlShownMock } = vi.hoisted(() => ({ isUrlShownMock: vi.fn<(url: URL) => boolean>() }));

vi.mock('../is-url-shown.js', () => ({ isUrlShown: isUrlShownMock }));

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
  beforeEach(() => {
    isUrlShownMock.mockReset().mockReturnValue(false);
  });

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

  // The redirecting URL is the current history entry, so Back would land on it and redirect again.
  it('replaces the history entry when the redirecting URL is the one already shown', () => {
    isUrlShownMock.mockReturnValue(true);

    expect(taxCategoryOpenedAs('/businesses/entity-1').headers.has('X-Remix-Replace')).toBe(true);
    expect(isUrlShownMock).toHaveBeenCalledWith(new URL('http://localhost/businesses/entity-1'));
  });

  // The page being left is the current entry then, and a replace would overwrite it.
  it('adds to the history when the redirecting URL is reached from another page', () => {
    isUrlShownMock.mockReturnValue(false);

    expect(taxCategoryOpenedAs('/businesses/entity-1').headers.has('X-Remix-Replace')).toBe(false);
  });

  it('keeps the tab when the target page has it', () => {
    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=details').headers.get('Location')).toBe(
      '/tax-categories/entity-1?tab=details',
    );
  });

  it('keeps the charges tab, which both pages have', () => {
    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=charges').headers.get('Location')).toBe(
      '/tax-categories/entity-1?tab=charges',
    );
    expect(
      thrownBy(() =>
        redirectToEntityType(LTD, 'TaxCategory', requestFor('/tax-categories/entity-1?tab=charges')),
      ).headers.get('Location'),
    ).toBe('/businesses/entity-1?tab=charges');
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

  it('keeps the year with the ledger tab, which both pages filter by year', () => {
    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=ledger&year=2025').headers.get('Location')).toBe(
      '/tax-categories/entity-1?tab=ledger&year=2025',
    );
    expect(taxCategoryOpenedAs('/businesses/entity-1?year=all&tab=ledger').headers.get('Location')).toBe(
      '/tax-categories/entity-1?tab=ledger&year=all',
    );
    expect(
      thrownBy(() =>
        redirectToEntityType(
          LTD,
          'TaxCategory',
          requestFor('/tax-categories/entity-1?tab=ledger&year=2025'),
        ),
      ).headers.get('Location'),
    ).toBe('/businesses/entity-1?tab=ledger&year=2025');
  });

  it('keeps the year with the balance tab, which both pages filter by year too', () => {
    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=balance&year=2025').headers.get('Location')).toBe(
      '/tax-categories/entity-1?tab=balance&year=2025',
    );
    expect(
      thrownBy(() =>
        redirectToEntityType(
          LTD,
          'TaxCategory',
          requestFor('/tax-categories/entity-1?tab=balance&year=all'),
        ),
      ).headers.get('Location'),
    ).toBe('/businesses/entity-1?tab=balance&year=all');
  });

  it('keeps the ledger tab alone when there is no year', () => {
    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=ledger').headers.get('Location')).toBe(
      '/tax-categories/entity-1?tab=ledger',
    );
  });

  it('drops the year with any other tab, and when the tab is dropped', () => {
    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=charges&year=2025').headers.get('Location')).toBe(
      '/tax-categories/entity-1?tab=charges',
    );
    expect(taxCategoryOpenedAs('/businesses/entity-1?tab=contact&year=2025').headers.get('Location')).toBe(
      '/tax-categories/entity-1',
    );
    expect(taxCategoryOpenedAs('/businesses/entity-1?year=2025').headers.get('Location')).toBe(
      '/tax-categories/entity-1',
    );
  });

  it('drops every other search param', () => {
    const thrown = taxCategoryOpenedAs('/businesses/entity-1?tab=details&chargesFilters=x&page=2');

    expect(thrown.headers.get('Location')).toBe('/tax-categories/entity-1?tab=details');
  });
});

describe('getEntityTypeRedirect', () => {
  it('keeps tab=balance across types', () => {
    expect(getEntityTypeRedirect(TAX_CATEGORY, 'Business', '?tab=balance')).toBe(
      '/tax-categories/entity-1?tab=balance',
    );
    expect(getEntityTypeRedirect(LTD, 'TaxCategory', '?tab=balance')).toBe(
      '/businesses/entity-1?tab=balance',
    );
  });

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

  it('keeps the year of the ledger tab', () => {
    expect(getEntityTypeRedirect(TAX_CATEGORY, 'Business', '?tab=ledger&year=2024')).toBe(
      '/tax-categories/entity-1?tab=ledger&year=2024',
    );
  });
});
