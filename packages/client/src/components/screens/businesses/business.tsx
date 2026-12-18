import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useLoaderData, useParams } from 'react-router-dom';
import { prefetchDocumentsSection } from '@/components/business/documents-section.js';
import Business from '@/components/business/index.js';
import { prefetchTransactionsSection } from '@/components/business/transactions-section.js';
import { entityTabPrefetches } from '@/components/financial-entity/use-entity-tab-prefetches.js';
import type { UserInfo } from '@/providers/user-provider.js';
import type { BusinessQuery } from '../../../relay/__generated__/BusinessQuery.graphql.js';
import { RelayProvider } from '../../../relay/environment.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { validateBusinessParams } from '../../../router/types.js';

/**
 * The business page's query: the fields of the page's components, each a fragment declared beside
 * the component that reads it, and the roles that decide which tabs the page has (read by the
 * router for its breadcrumbs, before the page renders). The tabs that list records fetch them in
 * queries of their own when they open.
 */
export const businessQuery = graphql`
  query BusinessQuery($businessId: UUID!) {
    financialEntity(id: $businessId) {
      __typename
      id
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
 * roles that the page query reads. Null for any other tab, and for the default one, which reads
 * the page query.
 */
export function prefetchBusinessLandingTab(
  businessId: string,
  searchParams: URLSearchParams,
  context: UserInfo['context'],
): Promise<unknown> | null {
  const shared = entityTabPrefetches(businessId, 'all', searchParams, context);
  switch (searchParams.get('tab')) {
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

  if (!financialEntity.business) {
    return <div>Business not found</div>;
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
