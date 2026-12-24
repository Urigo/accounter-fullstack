import { graphql } from 'react-relay';
import type { UseProviderCredentialsQuery } from '../relay/__generated__/UseProviderCredentialsQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';

const useProviderCredentialsQuery = graphql`
  query UseProviderCredentialsQuery {
    providerCredentials {
      id
      provider
      configuredAt
      businessId
      business {
        id
        name
      }
      prepaidCreditsTaxCategoryId
      prepaidCreditsTaxCategory {
        id
        name
      }
      feesTaxCategoryId
      feesTaxCategory {
        id
        name
      }
    }
  }
`;

/** A connected integration of the business, without its secrets. */
export type ProviderCredentialStatus =
  UseProviderCredentialsQuery['response']['providerCredentials'][number];

type UseProviderCredentials = {
  data: readonly ProviderCredentialStatus[] | undefined;
  fetching: boolean;
  error: Error | undefined;
  refetch: () => void;
};

export const useProviderCredentials = (): UseProviderCredentials => {
  const [{ data, fetching, error }, reexecute] = useSectionQuery<UseProviderCredentialsQuery>(
    useProviderCredentialsQuery,
    {},
  );

  return {
    data: data?.providerCredentials,
    fetching,
    error,
    refetch: () => void reexecute(),
  };
};
