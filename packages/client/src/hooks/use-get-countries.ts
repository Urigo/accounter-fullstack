import { useQuery } from 'urql';
import { AllCountriesDocument, type AllCountriesQuery } from '../gql/graphql.js';
import { getUrqlClient } from '../providers/urql.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllCountries {
    allCountries {
      id
      name
      code
    }
  }
`;

type AllCountries = Array<Omit<AllCountriesQuery['allCountries'][number], '__typename' | 'id'>>;

type UseAllCountries = {
  fetching: boolean;
  refresh: () => void;
  countries: AllCountries;
};

export const useAllCountries = (): UseAllCountries => {
  const [{ data, fetching, error }, fetch] = useQuery({ query: AllCountriesDocument });

  useQueryErrorToast(error, 'countries');

  return {
    fetching,
    // Past the lookup cache (`lookupCacheExchange`): a refresh asks the server.
    refresh: () => fetch({ requestPolicy: 'network-only' }),
    countries: data?.allCountries ?? [],
  };
};

/**
 * Reads the countries before a tab that shows them renders, for a route loader. The answer stays in
 * the lookup cache (`lookupCacheExchange`), where the hook above finds it without a request.
 */
export function prefetchAllCountries(): Promise<unknown> {
  return getUrqlClient().query(AllCountriesDocument, {}).toPromise();
}
