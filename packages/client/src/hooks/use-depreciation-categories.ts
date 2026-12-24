import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { depreciationCategoryLabel } from '../components/common/depreciation/depreciation-category-label.js';
import type { UseDepreciationCategoriesQuery } from '../relay/__generated__/UseDepreciationCategoriesQuery.graphql.js';
import { useLookupQuery } from '../relay/lookup-query.js';

const query = graphql`
  query UseDepreciationCategoriesQuery {
    depreciationCategories {
      id
      name
      percentage
    }
  }
`;

/** The depreciation categories, as a picker's options. With `pause`, nothing is asked yet. */
export function useDepreciationCategories({ pause = false }: { pause?: boolean } = {}): {
  categories: { value: string; label: string }[];
  fetching: boolean;
} {
  const [{ data, fetching }] = useLookupQuery<UseDepreciationCategoriesQuery>(query, {}, { pause });
  const categories = useMemo(
    () =>
      data?.depreciationCategories.map(category => ({
        value: category.id,
        label: depreciationCategoryLabel(category),
      })) ?? [],
    [data],
  );
  return { categories, fetching };
}
