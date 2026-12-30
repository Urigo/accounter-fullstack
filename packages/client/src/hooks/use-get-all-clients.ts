import { useMemo } from 'react';
import { graphql } from 'react-relay';
import type {
  UseGetAllClientsQuery,
  UseGetAllClientsQuery$data,
} from '../relay/__generated__/UseGetAllClientsQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetAllClientsQuery {
    allClients {
      id
      originalBusiness {
        id
        name
      }
    }
  }
`;

export type AllClients = Array<NonNullable<UseGetAllClientsQuery$data['allClients']>[number]>;

type UseGetAllClients = {
  fetching: boolean;
  refresh: () => void;
  clients: AllClients;
  selectableClients: Array<{ value: string; label: string }>;
};

export const useGetAllClients = (): UseGetAllClients => {
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetAllClientsQuery>(query, {});

  useQueryErrorToast(error, 'clients');

  const clients = useMemo(() => {
    return (
      data?.allClients
        ?.slice()
        .sort((a, b) => (a.originalBusiness.name > b.originalBusiness.name ? 1 : -1)) ?? []
    );
  }, [data]);

  const selectableClients = useMemo(() => {
    return clients.map(entity => ({
      value: entity.originalBusiness.id,
      label: entity.originalBusiness.name,
    }));
  }, [clients]);

  return {
    fetching,
    refresh,
    clients,
    selectableClients,
  };
};
