import type { ReactElement } from 'react';
import { useLoaderData, useParams } from 'react-router-dom';
import Business from '@/components/business/index.js';
import type { BusinessScreenQuery } from '../../../gql/graphql.js';
import { useMirroredQuery } from '../../../relay/mirrored-query.js';
import { businessScreenQuery } from '../../../relay/mirrored/business-screen.js';
import { validateBusinessParams } from '../../../router/types.js';

// The fields of the page. It is sent through Relay, as its copy in `relay/mirrored/` (run
// `yarn workspace @accounter/client mirror:relay` after changing it or a fragment it spreads).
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

/**
 * Rendered from the route's loader (`businessLoader`), which runs this query through Relay. The
 * screen reads it from Relay's store, so a save that refetches it shows everywhere on the page.
 */
export const BusinessScreen = (): ReactElement => {
  const loaded = useLoaderData() as BusinessScreenQuery;
  const [{ data }, refetch] = useMirroredQuery(
    businessScreenQuery,
    // The variables the loader fetched with, so the read finds its result in the store.
    validateBusinessParams(useParams()),
  );
  const financialEntity = data?.financialEntity ?? loaded.financialEntity;

  // The loader has already sent a tax category to its own page; this only narrows the type.
  if (financialEntity.__typename === 'TaxCategory') {
    return <div>Business not found</div>;
  }

  // Keyed by the entity, so the tabs' own state (a charges page index, a merge selection) starts
  // over when the route moves from one business to another.
  return <Business key={financialEntity.id} data={financialEntity} refetchBusiness={refetch} />;
};
