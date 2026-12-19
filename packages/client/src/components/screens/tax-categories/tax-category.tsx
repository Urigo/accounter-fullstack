import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useLoaderData, useParams } from 'react-router-dom';
import { entityTabPrefetches } from '@/components/financial-entity/use-entity-tab-prefetches.js';
import { TaxCategoryPage } from '@/components/tax-category/index.js';
import type { UserInfo } from '@/providers/user-provider.js';
import { t } from '../../../i18n/index.js';
import type { TaxCategoryQuery } from '../../../relay/__generated__/TaxCategoryQuery.graphql.js';
import { RelayProvider } from '../../../relay/environment.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { validateTaxCategoryParams } from '../../../router/types.js';

/**
 * The tax category page's query: the fields of the page's components, each a fragment declared
 * beside the component that reads it, and the name the router shows as the page's title.
 */
export const taxCategoryQuery = graphql`
  query TaxCategoryQuery($taxCategoryId: UUID!) {
    financialEntity(id: $taxCategoryId) {
      __typename
      id
      name
      # Null for a business, which the loader turns into a redirect.
      ...TaxCategory_entity @alias(as: "taxCategory")
    }
  }
`;

export type TaxCategoryScreenData = TaxCategoryQuery['response'];

/**
 * Fetches what the tab named in the URL (`?tab=`) will read, for the route's loader to start beside
 * the page query: the same prefetches, with the same variables (the current year without
 * `?year=`), as pointing at the tab (`components/tax-category/index.tsx`). Null for any other tab.
 */
export function prefetchTaxCategoryLandingTab(
  taxCategoryId: string,
  searchParams: URLSearchParams,
  context: UserInfo['context'],
): Promise<unknown> | null {
  const shared = entityTabPrefetches(
    taxCategoryId,
    new Date().getFullYear(),
    searchParams,
    context,
  );
  switch (searchParams.get('tab')) {
    case 'charges':
      return shared.charges();
    case 'ledger':
      return shared.ledger();
    case 'balance':
      return shared.balance();
    default:
      return null;
  }
}

/**
 * Rendered from the route's loader (`taxCategoryLoader`), which runs this query. The screen reads
 * it from Relay's store, so a save that refetches it shows everywhere on the page.
 */
export const TaxCategoryScreen = (): ReactElement => {
  const loaded = useLoaderData() as TaxCategoryScreenData;
  const [{ data }, refetch] = useSectionQuery<TaxCategoryQuery>(
    taxCategoryQuery,
    // The variables the loader fetched with, so the read finds its result in the store.
    validateTaxCategoryParams(useParams()),
  );
  const financialEntity = data?.financialEntity ?? loaded.financialEntity;

  // The loader has already turned anything else into a 404.
  if (!financialEntity.taxCategory) {
    return <div>{t('Tax category not found')}</div>;
  }

  // Keyed by the entity, so the tabs' own state (a merge selection) starts over when the route
  // moves from one category to another.
  return (
    <RelayProvider>
      <TaxCategoryPage
        key={financialEntity.id}
        entity={financialEntity.taxCategory}
        onSaved={() => void refetch()}
      />
    </RelayProvider>
  );
};
