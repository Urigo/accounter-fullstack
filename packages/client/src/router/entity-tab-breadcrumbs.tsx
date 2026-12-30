import type { Params } from 'react-router';
import { getEnabledBusinessTabs } from '../components/business/business-tabs.js';
import { resolveEntityTab } from '../components/financial-entity/resolve-entity-tab.js';
import type { BusinessScreenData } from '../components/screens/businesses/business.js';
import { t } from '../i18n/index.js';
import { BusinessNameCrumb } from './business-name-crumb.js';
import type { BusinessLedgerLoaderData } from './loaders/business-ledger-loader.js';
import {
  BUSINESS_DEFAULT_TAB,
  BUSINESS_TAB_LABELS,
  ROUTES,
  TAX_CATEGORY_DEFAULT_TAB,
  TAX_CATEGORY_TAB_LABELS,
  TAX_CATEGORY_TABS,
} from './routes.js';
import type { BreadcrumbContext, BreadcrumbItem } from './types.js';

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
 * The business's name, leading to its page, then the open tab.
 *
 * Some business tabs depend on the business (client, admin, security), so this reads the loader
 * data. That is undefined when the loader threw: then only the tabs every business has count, and
 * there is no name to show.
 */
export function businessTabBreadcrumb(
  _params: Params,
  { data, searchParams }: BreadcrumbContext,
): BreadcrumbItem[] {
  const screenData = data as BusinessScreenData | undefined;
  const enabledTabs = getEnabledBusinessTabs(screenData);
  const tab = resolveEntityTab(searchParams.get('tab'), enabledTabs, BUSINESS_DEFAULT_TAB);
  const name = screenData?.financialEntity?.name;
  return [...(name ? [{ title: name }] : []), { title: BUSINESS_TAB_LABELS[tab] }];
}

/** The full-screen ledger: the business's name, leading to its page, then "Ledger". */
export function businessLedgerBreadcrumb(
  params: Params,
  { data }: BreadcrumbContext,
): BreadcrumbItem[] {
  const { businessId } = params;
  const loaded = data as BusinessLedgerLoaderData | undefined;
  return [
    ...(businessId && loaded
      ? [
          {
            title: <BusinessNameCrumb name={loaded.businessName} />,
            path: ROUTES.BUSINESSES.DETAIL(businessId),
          },
        ]
      : []),
    { title: t('Ledger') },
  ];
}
