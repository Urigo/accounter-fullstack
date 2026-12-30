import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { depreciationCategoryOptions } from '../components/common/depreciation/depreciation-category-options.js';
import type { UseDepreciationCategoriesQuery } from '../relay/__generated__/UseDepreciationCategoriesQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';

const query = graphql`
  query UseDepreciationCategoriesQuery {
    depreciationCategories {
      id
      name
      percentage
      nameHe
      assetClass
      inUse
    }
  }
`;

/**
 * The depreciation categories, as a picker's options, in the order of
 * `depreciationCategoryOptions`. With `pause`, nothing is asked yet.
 */
export function useDepreciationCategories({ pause = false }: { pause?: boolean } = {}): {
  categories: { value: string; label: string; description?: string }[];
  fetching: boolean;
} {
  const [{ data, fetching }] = useLookupQuery<UseDepreciationCategoriesQuery>(query, {}, { pause });
  const categories = useMemo(
    () => depreciationCategoryOptions(data?.depreciationCategories ?? []),
    [data],
  );
  return { categories, fetching };
}
