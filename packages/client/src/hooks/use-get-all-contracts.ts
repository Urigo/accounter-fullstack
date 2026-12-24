import { useMemo } from 'react';
import { graphql } from 'react-relay';
import type {
  UseGetAllContractsQuery,
  UseGetAllContractsQuery$data,
} from '../relay/__generated__/UseGetAllContractsQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetAllContractsQuery {
    allOpenContracts {
      id
      client {
        id
        originalBusiness {
          id
          name
        }
      }
      billingCycle
    }
  }
`;

export type AllOpenContracts = Array<UseGetAllContractsQuery$data['allOpenContracts'][number]>;

type UseGetContracts = {
  fetching: boolean;
  refresh: () => void;
  openContracts: AllOpenContracts;
  selectableOpenContracts: Array<{ value: string; label: string }>;
};

export const useGetOpenContracts = (): UseGetContracts => {
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetAllContractsQuery>(query, {});

  useQueryErrorToast(error, 'contracts');

  const openContracts = useMemo(() => {
    return (
      data?.allOpenContracts
        ?.slice()
        .sort((a, b) =>
          a.client.originalBusiness.name > b.client.originalBusiness.name ? 1 : -1,
        ) ?? []
    );
  }, [data]);

  const selectableOpenContracts = useMemo(() => {
    return openContracts.map(entity => ({
      value: entity.id,
      label: entity.client.originalBusiness.name,
    }));
  }, [openContracts]);

  return {
    fetching,
    refresh,
    openContracts,
    selectableOpenContracts,
  };
};
