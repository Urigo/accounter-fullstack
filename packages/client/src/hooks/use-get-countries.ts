import { graphql } from 'react-relay';
import type {
  UseGetCountriesQuery,
  UseGetCountriesQuery$data,
} from '../relay/__generated__/UseGetCountriesQuery.graphql.js';
import { prefetchLookup, useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetCountriesQuery {
    allCountries {
      id
      name
      code
    }
  }
`;

type AllCountries = ReadonlyArray<
  Omit<UseGetCountriesQuery$data['allCountries'][number], '__typename' | 'id'>
>;

const NO_COUNTRIES: AllCountries = [];

type UseAllCountries = {
  fetching: boolean;
  refresh: () => void;
  countries: AllCountries;
};

export const useAllCountries = (): UseAllCountries => {
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetCountriesQuery>(query, {});

  useQueryErrorToast(error, 'countries');

  return {
    fetching,
    refresh,
    countries: data?.allCountries ?? NO_COUNTRIES,
  };
};

/**
 * Starts reading the countries before a tab that shows them renders, for a route loader. The
 * hook above shares the answer.
 */
export function prefetchAllCountries(): Promise<void> {
  return prefetchLookup<UseGetCountriesQuery>(query, {});
}
