import { useMemo } from 'react';
import { useQuery } from 'urql';
import { AllSortCodesDocument, type AllSortCodesQuery } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { getUrqlClient } from '../providers/urql.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllSortCodes($ownerId: String!) {
    allSortCodesByBusiness(ownerId: $ownerId) {
      id
      key
      name
      defaultIrsCode
    }
  }
`;

type SortCodes = Array<NonNullable<AllSortCodesQuery['allSortCodesByBusiness']>[number]>;

type UseGetSortCodes = {
  fetching: boolean;
  refresh: () => void;
  sortCodes: SortCodes;
  selectableSortCodes: Array<{ value: string; label: string }>;
};

export const useGetSortCodes = ({ ownerId }: { ownerId?: string | null }): UseGetSortCodes => {
  const [{ data, fetching, error }, fetch] = useQuery({
    query: AllSortCodesDocument,
    variables: { ownerId: ownerId! },
    pause: !ownerId,
  });

  useQueryErrorToast(error, t('sort codes'));

  const sortCodes = useMemo(() => {
    return (
      data?.allSortCodesByBusiness?.sort((a, b) => ((a.name ?? '') > (b.name ?? '') ? 1 : -1)) ?? []
    );
  }, [data]);

  const selectableSortCodes = useMemo(() => {
    return sortCodes.map(entity => ({
      value: entity.key.toString(),
      label: entity.name ?? '',
    }));
  }, [sortCodes]);

  return {
    fetching,
    // Past the lookup cache (`lookupCacheExchange`): a refresh asks the server.
    refresh: () => fetch({ requestPolicy: 'network-only' }),
    sortCodes,
    selectableSortCodes,
  };
};

/**
 * Reads the sort codes of a business's owner before a tab that shows them renders, for a route loader. The answer stays in
 * the lookup cache (`lookupCacheExchange`), where the hook above finds it without a request.
 */
export function prefetchSortCodes(ownerId: string): Promise<unknown> {
  return getUrqlClient().query(AllSortCodesDocument, { ownerId }).toPromise();
}
