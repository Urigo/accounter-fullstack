import { redirect, replace } from 'react-router-dom';
import { BUSINESS_TABS, ROUTES, TAX_CATEGORY_TABS, type FinancialEntityRef } from '../routes.js';
import { isUrlShown } from './is-url-shown.js';

/** The tabs both pages filter by `?year=` */
const YEAR_FILTERED_TABS: readonly string[] = ['ledger', 'balance'];

/** The kind of detail page a screen is: a tax category has its own, any other entity is a business. */
export type EntityPageType = 'Business' | 'TaxCategory';

/**
 * Where an entity opened on the wrong detail page belongs, or null when this is the right page.
 *
 * `?tab=` is kept only when the target page has that tab. `?year=` is kept when that tab is the
 * ledger or the balance, the tabs whose year filter the two pages share. Every other search param is dropped: the two
 * pages share none of the rest.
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
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  const href = ROUTES.FINANCIAL_ENTITIES.DETAIL(entity);
  if (!tab || !targetTabs.includes(tab)) {
    return href;
  }

  const kept = new URLSearchParams({ tab });
  const year = params.get('year');
  if (YEAR_FILTERED_TABS.includes(tab) && year !== null) {
    kept.set('year', year);
  }
  return `${href}?${kept}`;
}

/**
 * For a detail route's loader: sends an entity that belongs on the other detail page there, and
 * does nothing when it is on the right one.
 *
 * How the redirect treats the history depends on how the URL was reached:
 * - Direct load, reload, Back/Forward: the redirecting URL is already the current entry, so it is
 *   replaced. A plain redirect would keep it, and Back would land on it and redirect again.
 * - A link click: the page being left is still the current entry (the new one is not committed
 *   until the loaders finish), so a replace would overwrite it and Back would skip it. A plain
 *   redirect adds the target after it, and the redirecting URL never enters the history.
 */
export function redirectToEntityType(
  entity: FinancialEntityRef,
  expected: EntityPageType,
  request: Request,
): void {
  const url = new URL(request.url);
  const target = getEntityTypeRedirect(entity, expected, url.search);
  if (target) {
    throw (isUrlShown(url) ? replace : redirect)(target);
  }
}
