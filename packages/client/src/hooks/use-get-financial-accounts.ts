import { useMemo } from 'react';
import { useQuery } from 'urql';
import {
  AllFinancialAccountsDocument,
  type AllFinancialAccountsQuery,
  type FinancialAccountType,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllFinancialAccounts {
    allFinancialAccounts {
      id
      name
      type
    }
  }
`;

type AllFinancialAccounts = Array<
  NonNullable<AllFinancialAccountsQuery['allFinancialAccounts']>[number]
>;

type UseGetFinancialAccounts = {
  fetching: boolean;
  refresh: () => void;
  financialAccounts: AllFinancialAccounts;
  selectableFinancialAccounts: Array<{
    value: string;
    label: string;
    type: FinancialAccountType;
  }>;
};

/** `pause` skips the request until it is false, for a caller that needs the list only sometimes. */
export const useGetFinancialAccounts = ({
  pause = false,
}: { pause?: boolean } = {}): UseGetFinancialAccounts => {
  const [{ data, fetching, error }, fetch] = useQuery({
    query: AllFinancialAccountsDocument,
    pause,
  });

  useQueryErrorToast(error, t('financial accounts'));

  const financialAccounts = useMemo(() => {
    return data?.allFinancialAccounts?.sort((a, b) => (a.name > b.name ? 1 : -1)) ?? [];
  }, [data]);

  const selectableFinancialAccounts = useMemo(() => {
    return financialAccounts.map(account => ({
      value: account.id,
      label: account.name,
      type: account.type,
    }));
  }, [financialAccounts]);

  return {
    fetching,
    // Past the lookup cache (`lookupCacheExchange`): a refresh asks the server.
    refresh: () => fetch({ requestPolicy: 'network-only' }),
    financialAccounts,
    selectableFinancialAccounts,
  };
};
