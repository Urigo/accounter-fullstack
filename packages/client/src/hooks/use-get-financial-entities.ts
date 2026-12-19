import { useMemo } from 'react';
import { useQuery } from 'urql';
import { AllFinancialEntitiesDocument, type AllFinancialEntitiesQuery } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllFinancialEntities {
    allFinancialEntities {
      nodes {
        id
        name
      }
    }
  }
`;

type AllCountries = Array<
  NonNullable<AllFinancialEntitiesQuery['allFinancialEntities']>['nodes'][number]
>;

type UseGetFinancialEntities = {
  fetching: boolean;
  refresh: () => void;
  financialEntities: AllCountries;
  selectableFinancialEntities: Array<{ value: string; label: string }>;
};

/** `pause` skips the request until it is false, for a caller that needs the list only sometimes. */
export const useGetFinancialEntities = ({
  pause = false,
}: { pause?: boolean } = {}): UseGetFinancialEntities => {
  const [{ data, fetching, error }, fetch] = useQuery({
    query: AllFinancialEntitiesDocument,
    pause,
  });

  useQueryErrorToast(error, t('financial entities'));

  const financialEntities = useMemo(() => {
    // Case-insensitive, so lower-case names are not all pushed below every capitalised one.
    return [...(data?.allFinancialEntities?.nodes ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
  }, [data]);

  const selectableFinancialEntities = useMemo(() => {
    return financialEntities.map(entity => ({
      value: entity.id,
      label: entity.name,
    }));
  }, [financialEntities]);

  return {
    fetching,
    // Past the lookup cache (`lookupCacheExchange`): a refresh asks the server.
    refresh: () => fetch({ requestPolicy: 'network-only' }),
    financialEntities,
    selectableFinancialEntities,
  };
};
