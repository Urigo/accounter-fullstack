import { useMemo } from 'react';
import { graphql } from 'react-relay';
import type { FinancialAccountType } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import type {
  UseGetFinancialAccountsQuery,
  UseGetFinancialAccountsQuery$data,
} from '../relay/__generated__/UseGetFinancialAccountsQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetFinancialAccountsQuery {
    allFinancialAccounts {
      id
      name
      type
    }
  }
`;

type FinancialAccount = Omit<
  UseGetFinancialAccountsQuery$data['allFinancialAccounts'][number],
  'type'
> & { type: FinancialAccountType };
type AllFinancialAccounts = FinancialAccount[];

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
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetFinancialAccountsQuery>(
    query,
    {},
    { pause },
  );

  useQueryErrorToast(error, t('financial accounts'));

  const financialAccounts = useMemo(() => {
    // Relay types the kind as its literal values, which are those of the enum.
    const accounts = (data?.allFinancialAccounts ?? []) as readonly FinancialAccount[];
    return [...accounts].sort((a, b) => (a.name > b.name ? 1 : -1));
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
    refresh,
    financialAccounts,
    selectableFinancialAccounts,
  };
};
