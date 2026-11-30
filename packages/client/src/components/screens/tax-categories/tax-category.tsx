import type { ReactElement } from 'react';
import { useLoaderData } from 'react-router-dom';
import { useEntityScreenRefresh } from '@/components/financial-entity/use-entity-screen-refresh.js';
import { TaxCategoryPage } from '@/components/tax-category/index.js';
import type { TaxCategoryScreenQuery } from '../../../gql/graphql.js';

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

/** The screen only renders loader data, so there is no urql query of its own to refetch. */
const noRefetch = (): void => {};

/** Rendered from the route's loader (`taxCategoryLoader`), which runs this query. */
export const TaxCategoryScreen = (): ReactElement => {
  const { financialEntity } = useLoaderData() as TaxCategoryScreenQuery;
  const refresh = useEntityScreenRefresh({ hasLoaderData: true, refetch: noRefetch });

  // The loader has already turned anything else into a 404.
  if (financialEntity.__typename !== 'TaxCategory') {
    return <div>Tax category not found</div>;
  }

  return <TaxCategoryPage data={financialEntity} onSaved={() => void refresh()} />;
};
