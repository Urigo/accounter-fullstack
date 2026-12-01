import { useCallback, type ReactElement } from 'react';
import { useLoaderData, useParams, useRevalidator } from 'react-router-dom';
import { useQuery } from 'urql';
import Business from '@/components/business/index.js';
import { BusinessScreenDocument, type BusinessScreenQuery } from '../../../gql/graphql.js';
import { AccounterLoader } from '../../common/index.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BusinessScreen($businessId: UUID!) {
    business(id: $businessId) {
      id
      ...BusinessPage
    }
  }
`;

export const BusinessScreen = (): ReactElement => {
  const { businessId } = useParams<{ businessId: string }>();

  // Present when the route's loader ran; `undefined` on a route without one.
  const loaderData = useLoaderData() as BusinessScreenQuery | undefined;
  const { revalidate } = useRevalidator();

  // Only fetch if we don't have loader data
  const [{ data, fetching }, fetchBusiness] = useQuery({
    query: BusinessScreenDocument,
    pause: !businessId || !!loaderData,
    variables: {
      businessId: businessId ?? '',
    },
  });

  // With loader data, the loader is the source of truth: re-run it so the screen shows what was just
  // saved. The urql query is paused then, so refetching it would update a result nobody renders.
  // (The loader's urql client has no document cache, so re-running it always reaches the network.)
  const hasLoaderData = !!loaderData;
  const refetchBusiness = useCallback(async (): Promise<void> => {
    if (hasLoaderData) {
      await revalidate();
      return;
    }
    fetchBusiness({ requestPolicy: 'network-only' });
  }, [hasLoaderData, revalidate, fetchBusiness]);

  // Use loader data if available, otherwise use query data
  const businessData = loaderData || data;
  const isLoading = !loaderData && fetching;

  if (isLoading && !businessData?.business) {
    return <AccounterLoader />;
  }

  if (!businessId || !businessData?.business) {
    return <div>Business not found</div>;
  }

  return <Business data={businessData.business} refetchBusiness={refetchBusiness} />;
};
