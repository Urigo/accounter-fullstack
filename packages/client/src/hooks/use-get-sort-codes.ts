import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type {
  UseGetSortCodesQuery,
  UseGetSortCodesQuery$data,
} from '../relay/__generated__/UseGetSortCodesQuery.graphql.js';
import { prefetchLookup, useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetSortCodesQuery($ownerId: String!) {
    allSortCodesByBusiness(ownerId: $ownerId) {
      id
      key
      name
      defaultIrsCode
    }
  }
`;

export type SortCodes = Array<UseGetSortCodesQuery$data['allSortCodesByBusiness'][number]>;

type UseGetSortCodes = {
  fetching: boolean;
  refresh: () => void;
  sortCodes: SortCodes;
  selectableSortCodes: Array<{ value: string; label: string }>;
};

export const useGetSortCodes = ({ ownerId }: { ownerId?: string | null }): UseGetSortCodes => {
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetSortCodesQuery>(
    query,
    { ownerId: ownerId ?? '' },
    { pause: !ownerId },
  );

  useQueryErrorToast(error, t('sort codes'));

  const sortCodes = useMemo(() => {
    return (
      data?.allSortCodesByBusiness
        ?.slice()
        .sort((a, b) => ((a.name ?? '') > (b.name ?? '') ? 1 : -1)) ?? []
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
    refresh,
    sortCodes,
    selectableSortCodes,
  };
};

/**
 * Starts reading the sort codes of a business's owner before a tab that shows them renders, for a route loader. The
 * hook above shares the answer.
 */
export function prefetchSortCodes(ownerId: string): Promise<void> {
  return prefetchLookup<UseGetSortCodesQuery>(query, { ownerId });
}
