import type { Params } from 'react-router-dom';
import { getEnabledBusinessTabs } from '../components/business/business-tabs.js';
import { resolveEntityTab } from '../components/financial-entity/resolve-entity-tab.js';
import type { BusinessScreenData } from '../components/screens/businesses/business.js';
import {
  BUSINESS_DEFAULT_TAB,
  BUSINESS_TAB_LABELS,
  TAX_CATEGORY_DEFAULT_TAB,
  TAX_CATEGORY_TAB_LABELS,
  TAX_CATEGORY_TABS,
} from './routes.js';
import type { BreadcrumbContext } from './types.js';

/**
 * Breadcrumbs of the entity detail routes: the tab that is open, as the page resolves `?tab=`. A
 * missing, unknown or disabled tab names the tab the page falls back to.
 */

/** Every tax category tab is always enabled, so the breadcrumb needs no loader data. */
export function taxCategoryTabBreadcrumb(_params: Params, { searchParams }: BreadcrumbContext) {
  const tab = resolveEntityTab(
    searchParams.get('tab'),
    TAX_CATEGORY_TABS,
    TAX_CATEGORY_DEFAULT_TAB,
  );
  return TAX_CATEGORY_TAB_LABELS[tab];
}

/**
 * Some business tabs depend on the business (client, admin, security), so this reads the loader
 * data. That is undefined when the loader threw, and then only the tabs every business has count.
 */
export function businessTabBreadcrumb(_params: Params, { data, searchParams }: BreadcrumbContext) {
  const enabledTabs = getEnabledBusinessTabs(data as BusinessScreenData | undefined);
  const tab = resolveEntityTab(searchParams.get('tab'), enabledTabs, BUSINESS_DEFAULT_TAB);
  return BUSINESS_TAB_LABELS[tab];
}
