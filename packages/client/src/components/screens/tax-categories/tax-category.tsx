import type { ReactElement } from 'react';
import { useLoaderData, useParams } from 'react-router-dom';
import { TaxCategoryPage } from '@/components/tax-category/index.js';
import type { TaxCategoryScreenQuery } from '../../../gql/graphql.js';
import { useMirroredQuery } from '../../../relay/mirrored-query.js';
import { taxCategoryScreenQuery } from '../../../relay/mirrored/tax-category-screen.js';
import { validateTaxCategoryParams } from '../../../router/types.js';

// The fields of the page. It is sent through Relay, as its copy in `relay/mirrored/` (run
// `yarn workspace @accounter/client mirror:relay` after changing it or a fragment it spreads).
// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query TaxCategoryScreen($taxCategoryId: UUID!) {
    financialEntity(id: $taxCategoryId) {
      __typename
      id
      name
      ... on TaxCategory {
        ...TaxCategoryPage
      }
    }
  }
`;

/**
 * Rendered from the route's loader (`taxCategoryLoader`), which runs this query through Relay. The
 * screen reads it from Relay's store, so a save that refetches it shows everywhere on the page.
 */
export const TaxCategoryScreen = (): ReactElement => {
  const loaded = useLoaderData() as TaxCategoryScreenQuery;
  const [{ data }, refetch] = useMirroredQuery(
    taxCategoryScreenQuery,
    // The variables the loader fetched with, so the read finds its result in the store.
    validateTaxCategoryParams(useParams()),
  );
  const financialEntity = data?.financialEntity ?? loaded.financialEntity;

  // The loader has already turned anything else into a 404.
  if (financialEntity.__typename !== 'TaxCategory') {
    return <div>Tax category not found</div>;
  }

  // Keyed by the entity, so the tabs' own state (a charges page index, a merge selection) starts
  // over when the route moves from one category to another.
  return (
    <TaxCategoryPage
      key={financialEntity.id}
      data={financialEntity}
      onSaved={() => void refetch()}
    />
  );
};
