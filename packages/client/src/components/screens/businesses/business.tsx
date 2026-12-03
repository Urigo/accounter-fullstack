import type { ReactElement } from 'react';
import { useLoaderData, useRevalidator } from 'react-router-dom';
import Business from '@/components/business/index.js';
import type { BusinessScreenQuery } from '../../../gql/graphql.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BusinessScreen($businessId: UUID!) {
    financialEntity(id: $businessId) {
      __typename
      id
      ... on Business {
        ...BusinessPage
      }
    }
  }
`;

/** Rendered from the route's loader (`businessLoader`), which runs this query. */
export const BusinessScreen = (): ReactElement => {
  const { financialEntity } = useLoaderData() as BusinessScreenQuery;
  const { revalidate } = useRevalidator();

  // The loader has already sent a tax category to its own page; this only narrows the type.
  if (financialEntity.__typename === 'TaxCategory') {
    return <div>Business not found</div>;
  }

  // Keyed by the entity, so the tabs' own state (a charges page index, a merge selection) starts
  // over when the route moves from one business to another.
  return <Business key={financialEntity.id} data={financialEntity} refetchBusiness={revalidate} />;
};
