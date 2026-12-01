import { replace } from 'react-router-dom';
import { BUSINESS_TABS, ROUTES, TAX_CATEGORY_TABS, type FinancialEntityRef } from '../routes.js';

/** The kind of detail page a screen is: a tax category has its own, any other entity is a business. */
export type EntityPageType = 'Business' | 'TaxCategory';

/**
 * Where an entity opened on the wrong detail page belongs, or null when this is the right page.
 *
 * `?tab=` is kept only when the target page has that tab, and every other search param is dropped:
 * the two pages share none of their other params.
 *
 * @param search the search string of the URL that was opened, with or without the leading `?`
 */
export function getEntityTypeRedirect(
  entity: FinancialEntityRef,
  expected: EntityPageType,
  search: string,
): string | null {
  const actual: EntityPageType = entity.__typename === 'TaxCategory' ? 'TaxCategory' : 'Business';
  if (actual === expected) {
    return null;
  }

  const targetTabs: readonly string[] =
    actual === 'TaxCategory' ? TAX_CATEGORY_TABS : BUSINESS_TABS;
  const tab = new URLSearchParams(search).get('tab');
  const href = ROUTES.FINANCIAL_ENTITIES.DETAIL(entity);
  return tab && targetTabs.includes(tab) ? `${href}?tab=${encodeURIComponent(tab)}` : href;
}

/**
 * For a detail route's loader: sends an entity that belongs on the other detail page there, and
 * does nothing when it is on the right one. The redirect replaces the history entry, so Back does
 * not return to the URL that redirected.
 */
export function redirectToEntityType(
  entity: FinancialEntityRef,
  expected: EntityPageType,
  request: Request,
): void {
  const target = getEntityTypeRedirect(entity, expected, new URL(request.url).search);
  if (target) {
    throw replace(target);
  }
}
