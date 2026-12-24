import { useMemo } from 'react';
import { graphql } from 'react-relay';
import type {
  UseGetBusinessesQuery,
  UseGetBusinessesQuery$data,
} from '../relay/__generated__/UseGetBusinessesQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetBusinessesQuery {
    allBusinesses {
      nodes {
        id
        name
        ownerId
      }
    }
  }
`;

type Businesses = Array<NonNullable<UseGetBusinessesQuery$data['allBusinesses']>['nodes'][number]>;

type UseGetBusinesses = {
  fetching: boolean;
  refresh: () => void;
  businesses: Businesses;
  selectableBusinesses: Array<{ value: string; label: string }>;
};

export const useGetBusinesses = ({ pause = false }: { pause?: boolean } = {}): UseGetBusinesses => {
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetBusinessesQuery>(
    query,
    {},
    { pause },
  );

  useQueryErrorToast(error, 'businesses');

  const businesses = useMemo(() => {
    return data?.allBusinesses?.nodes.slice().sort((a, b) => (a.name > b.name ? 1 : -1)) ?? [];
  }, [data]);

  const selectableBusinesses = useMemo(() => {
    return businesses.map(entity => ({
      value: entity.id,
      label: entity.name,
    }));
  }, [businesses]);

  return {
    fetching,
    refresh,
    businesses,
    selectableBusinesses,
  };
};
