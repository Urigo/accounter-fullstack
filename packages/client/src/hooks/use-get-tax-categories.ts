import { useMemo } from 'react';
import { useQuery } from 'urql';
import { AllTaxCategoriesDocument, type AllTaxCategoriesQuery } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { getUrqlClient } from '../providers/urql.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllTaxCategories {
    taxCategories {
      id
      name
    }
  }
`;

type AllCountries = Array<NonNullable<AllTaxCategoriesQuery['taxCategories']>[number]>;

type UseGetTaxCategories = {
  fetching: boolean;
  refresh: () => void;
  taxCategories: AllCountries;
  selectableTaxCategories: Array<{ value: string; label: string }>;
};

export const useGetTaxCategories = (): UseGetTaxCategories => {
  const [{ data, fetching, error }, fetch] = useQuery({
    query: AllTaxCategoriesDocument,
  });

  useQueryErrorToast(error, t('tax categories'));

  const taxCategories = useMemo(() => {
    return data?.taxCategories?.sort((a, b) => (a.name > b.name ? 1 : -1)) ?? [];
  }, [data]);

  const selectableTaxCategories = useMemo(() => {
    return taxCategories.map(entity => ({
      value: entity.id,
      label: entity.name,
    }));
  }, [taxCategories]);

  return {
    fetching,
    // Past the lookup cache (`lookupCacheExchange`): a refresh asks the server.
    refresh: () => fetch({ requestPolicy: 'network-only' }),
    taxCategories,
    selectableTaxCategories,
  };
};

/**
 * Reads the tax categories before a tab that shows them renders, for a route loader. The answer stays in
 * the lookup cache (`lookupCacheExchange`), where the hook above finds it without a request.
 */
export function prefetchTaxCategories(): Promise<unknown> {
  return getUrqlClient().query(AllTaxCategoriesDocument, {}).toPromise();
}
