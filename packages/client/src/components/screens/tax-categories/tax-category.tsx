import type { ReactElement } from 'react';
import { Navigate, useLoaderData, useLocation, useParams } from 'react-router-dom';
import { useQuery } from 'urql';
import { useEntityScreenRefresh } from '@/components/financial-entity/use-entity-screen-refresh.js';
import { TaxCategoryPage } from '@/components/tax-category/index.js';
import { getEntityTypeRedirect } from '@/router/loaders/redirect-to-entity-type.js';
import { TaxCategoryScreenDocument, type TaxCategoryScreenQuery } from '../../../gql/graphql.js';
import { AccounterLoader } from '../../common/index.js';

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

export const TaxCategoryScreen = (): ReactElement => {
  const { taxCategoryId } = useParams<{ taxCategoryId: string }>();
  const { search } = useLocation();

  // Present when the route's loader (`taxCategoryLoader`) ran; `undefined` on a route without one.
  const loaderData = useLoaderData() as TaxCategoryScreenQuery | undefined;

  // Only fetch if we don't have loader data
  const [{ data, fetching }, fetchTaxCategory] = useQuery({
    query: TaxCategoryScreenDocument,
    pause: !taxCategoryId || !!loaderData,
    variables: { taxCategoryId: taxCategoryId ?? '' },
  });

  const refresh = useEntityScreenRefresh({
    hasLoaderData: !!loaderData,
    refetch: fetchTaxCategory,
  });

  const screenData = loaderData || data;
  if (!loaderData && fetching && !screenData?.financialEntity) {
    return <AccounterLoader />;
  }

  const entity = screenData?.financialEntity;
  if (!taxCategoryId || !entity) {
    return <div>Tax category not found</div>;
  }

  // The route's loader redirects a business already; this is the same rule for a route without one.
  const businessPage = getEntityTypeRedirect(entity, 'TaxCategory', search);
  if (businessPage) {
    return <Navigate replace to={businessPage} />;
  }

  if (entity.__typename !== 'TaxCategory') {
    return <div>Tax category not found</div>;
  }

  return <TaxCategoryPage data={entity} onSaved={() => void refresh()} />;
};
