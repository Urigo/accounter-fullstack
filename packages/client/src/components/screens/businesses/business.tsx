import { useEffect, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useLoaderData, useParams, useRevalidator } from 'react-router';
import { prefetchDocumentsSection } from '@/components/business/documents-section.js';
import Business from '@/components/business/index.js';
import { prefetchTransactionsSection } from '@/components/business/transactions-section.js';
import { entityTabPrefetches } from '@/components/financial-entity/use-entity-tab-prefetches.js';
import { prefetchAll } from '@/components/financial-entity/use-prefetch-tabs.js';
import { prefetchAllCountries } from '@/hooks/use-get-countries.js';
import { prefetchSortCodes } from '@/hooks/use-get-sort-codes.js';
import { prefetchTags } from '@/hooks/use-get-tags.js';
import { prefetchTaxCategories } from '@/hooks/use-get-tax-categories.js';
import type { UserInfo } from '@/providers/user-context.js';
import { BUSINESS_DEFAULT_TAB } from '@/router/routes.js';
import { t } from '../../../i18n/index.js';
import type { BusinessQuery } from '../../../relay/__generated__/BusinessQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { validateBusinessParams } from '../../../router/types.js';

/**
 * The business page's query: the fields of the page's components, each a fragment declared beside
 * the component that reads it, and the name and the roles that decide which tabs the page has (read
 * by the router for its breadcrumbs, before the page renders). The tabs that list records fetch them in
 * queries of their own when they open.
 */
export const businessQuery = graphql`
  query BusinessQuery($businessId: UUID!) {
    financialEntity(id: $businessId) {
      __typename
      id
      name
      ... on LtdFinancialEntity {
        clientInfo {
          id
        }
        adminInfo {
          id
        }
        securityInfo {
          id
        }
      }
      # Null for a tax category, which the loader turns into a redirect.
      ...Business_entity @alias(as: "business")
    }
  }
`;

export type BusinessScreenData = BusinessQuery['response'];

/**
 * Fetches what the tab named in the URL (`?tab=`) will read, for the route's loader to start beside
 * the page query, so a page opened on a tab doesn't wait for the page to render first. The same
 * prefetches, with the same variables, as pointing at the tab (`components/business/index.tsx`), so
 * the tab finds its data in the store. Only the tabs every business has: the others depend on
 * roles that the page query reads. Contact (the default) and Config read the page query and some
 * lookup lists; those lists are fetched here. Null for any other tab.
 */
export function prefetchBusinessLandingTab(
  businessId: string,
  searchParams: URLSearchParams,
  context: UserInfo['context'],
): Promise<unknown> | null {
  const shared = entityTabPrefetches(businessId, 'all', searchParams, context);
  switch (searchParams.get('tab') ?? BUSINESS_DEFAULT_TAB) {
    // Contact and Config read only lookup lists besides the page query, which the screen's
    // components would ask for only once the page has rendered.
    case 'contact':
      return prefetchAllCountries();
    case 'config':
      // The sort codes are the business owner's, which only the page query returns. In a
      // single-business read scope every business the user can open is that business's, so it is
      // the owner; in a wider one the owner is not known yet, and the tab asks for them itself.
      return prefetchAll(
        prefetchTags(),
        prefetchTaxCategories(),
        context.activeReadScope.length === 1 ? prefetchSortCodes(context.activeReadScope[0]) : null,
      );
    case 'charges':
      return shared.charges();
    case 'ledger':
      return shared.ledger();
    case 'balance':
      return shared.balance();
    case 'transactions':
      return prefetchTransactionsSection(businessId);
    case 'documents':
      return prefetchDocumentsSection(businessId);
    default:
      return null;
  }
}

/**
 * Rendered from the route's loader (`businessLoader`), which runs this query. The screen reads it
 * from Relay's store, so a save that refetches it shows everywhere on the page.
 */
export const BusinessScreen = (): ReactElement => {
  const loaded = useLoaderData() as BusinessScreenData;
  const [{ data }, refetch] = useSectionQuery<BusinessQuery>(
    businessQuery,
    // The variables the loader fetched with, so the read finds its result in the store.
    validateBusinessParams(useParams()),
  );
  const financialEntity = data?.financialEntity ?? loaded.financialEntity;

  // The breadcrumb names the business from the loader's data, which a rename does not change.
  const { revalidate } = useRevalidator();
  const isRenamed =
    financialEntity.id === loaded.financialEntity.id &&
    financialEntity.name !== loaded.financialEntity.name;
  useEffect(() => {
    if (isRenamed) {
      void revalidate();
    }
  }, [isRenamed, revalidate]);

  if (!financialEntity.business) {
    return <div>{t('Business not found')}</div>;
  }

  return (
    <RelayProvider>
      <Business
        key={financialEntity.id}
        entity={financialEntity.business}
        refetchBusiness={refetch}
      />
    </RelayProvider>
  );
};
