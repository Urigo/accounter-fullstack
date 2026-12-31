import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type {
  UseGetTaxCategoriesQuery,
  UseGetTaxCategoriesQuery$data,
} from '../relay/__generated__/UseGetTaxCategoriesQuery.graphql.js';
import { prefetchLookup, useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetTaxCategoriesQuery {
    taxCategories {
      id
      name
    }
  }
`;

type AllCountries = Array<NonNullable<UseGetTaxCategoriesQuery$data['taxCategories']>[number]>;

type UseGetTaxCategories = {
  fetching: boolean;
  refresh: () => void;
  taxCategories: AllCountries;
  selectableTaxCategories: Array<{ value: string; label: string }>;
};

export const useGetTaxCategories = (): UseGetTaxCategories => {
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetTaxCategoriesQuery>(query, {});

  useQueryErrorToast(error, t('tax categories'));

  const taxCategories = useMemo(() => {
    return data?.taxCategories?.slice().sort((a, b) => (a.name > b.name ? 1 : -1)) ?? [];
  }, [data]);

  const selectableTaxCategories = useMemo(() => {
    return taxCategories.map(entity => ({
      value: entity.id,
      label: entity.name,
    }));
  }, [taxCategories]);

  return {
    fetching,
    refresh,
    taxCategories,
    selectableTaxCategories,
  };
};

/**
 * Starts reading the tax categories before a tab that shows them renders, for a route loader. The
 * hook above shares the answer.
 */
export function prefetchTaxCategories(): Promise<void> {
  return prefetchLookup<UseGetTaxCategoriesQuery>(query, {});
}
