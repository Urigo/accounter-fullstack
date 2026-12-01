import type { ReactElement } from 'react';
import { Navigate, useLoaderData, useLocation, useParams } from 'react-router-dom';
import { useQuery } from 'urql';
import Business from '@/components/business/index.js';
import { useEntityScreenRefresh } from '@/components/financial-entity/use-entity-screen-refresh.js';
import { getEntityTypeRedirect } from '@/router/loaders/redirect-to-entity-type.js';
import { BusinessScreenDocument, type BusinessScreenQuery } from '../../../gql/graphql.js';
import { AccounterLoader } from '../../common/index.js';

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

export const BusinessScreen = (): ReactElement => {
  const { businessId } = useParams<{ businessId: string }>();
  const { search } = useLocation();

  // Present when the route's loader ran; `undefined` on a route without one.
  const loaderData = useLoaderData() as BusinessScreenQuery | undefined;

  // Only fetch if we don't have loader data
  const [{ data, fetching }, fetchBusiness] = useQuery({
    query: BusinessScreenDocument,
    pause: !businessId || !!loaderData,
    variables: {
      businessId: businessId ?? '',
    },
  });

  const refetchBusiness = useEntityScreenRefresh({
    hasLoaderData: !!loaderData,
    refetch: fetchBusiness,
  });

  // Use loader data if available, otherwise use query data
  const businessData = loaderData || data;
  const isLoading = !loaderData && fetching;

  if (isLoading && !businessData?.financialEntity) {
    return <AccounterLoader />;
  }

  const entity = businessData?.financialEntity;
  if (!businessId || !entity) {
    return <div>Business not found</div>;
  }

  // The route's loader redirects a tax category already; this is the same rule for a route
  // without one.
  const taxCategoryPage = getEntityTypeRedirect(entity, 'Business', search);
  if (taxCategoryPage) {
    return <Navigate replace to={taxCategoryPage} />;
  }

  // Narrows the type for the page; the redirect above has already handled a tax category.
  if (entity.__typename === 'TaxCategory') {
    return <div>Business not found</div>;
  }

  // Keyed by the entity, so the tabs' own state (a charges page index, a merge selection) starts
  // over when the route moves from one business to another.
  return <Business key={entity.id} data={entity} refetchBusiness={refetchBusiness} />;
};
