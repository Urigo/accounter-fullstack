import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type {
  UseGetFinancialEntitiesQuery,
  UseGetFinancialEntitiesQuery$data,
} from '../relay/__generated__/UseGetFinancialEntitiesQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetFinancialEntitiesQuery {
    allFinancialEntities {
      nodes {
        id
        name
      }
    }
  }
`;

type AllCountries = Array<
  NonNullable<UseGetFinancialEntitiesQuery$data['allFinancialEntities']>['nodes'][number]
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
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetFinancialEntitiesQuery>(
    query,
    {},
    { pause },
  );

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
    refresh,
    financialEntities,
    selectableFinancialEntities,
  };
};
