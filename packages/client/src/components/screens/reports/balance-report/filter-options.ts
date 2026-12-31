import { useMemo } from 'react';
import { graphql } from 'react-relay';
import type { FilterOptionsQuery } from '../../../../relay/__generated__/FilterOptionsQuery.graphql.js';
import { useSectionQuery } from '../../../../relay/section-query.js';
import type { FilterNames } from './utils.js';

/** What the filters choose from, in one request: for the form's pickers and for the chips. */
const filterOptionsQuery = graphql`
  query FilterOptionsQuery {
    allAdminBusinesses {
      id
      name
    }
    allFinancialEntities {
      nodes {
        id
        name
      }
    }
    allFinancialAccounts {
      id
      name
    }
    allTags {
      id
      name
      namePath
    }
  }
`;

export type FilterOption = { value: string; label: string };

/** Options by name, whatever its case. */
function toOptions(
  items: readonly { id: string; name: string }[] | null | undefined,
): FilterOption[] {
  return (items ?? [])
    .map(({ id, name }) => ({ value: id, label: name }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

export type FilterOptions = {
  /** Nothing to choose from yet. */
  loading: boolean;
  adminBusinesses: FilterOption[];
  financialEntities: FilterOption[];
  financialAccounts: FilterOption[];
  tags: FilterOption[];
  /** The name of each entity, account and tag by its id. */
  names: FilterNames;
};

/** A failure is reported by the network layer, unless `quiet`. */
export function useFilterOptions(
  options: { pause?: boolean; quiet?: boolean } = {},
): FilterOptions {
  const [{ data, fetching }] = useSectionQuery<FilterOptionsQuery>(filterOptionsQuery, {}, options);
  return useMemo(
    () => ({
      loading: fetching && !data,
      adminBusinesses: toOptions(data?.allAdminBusinesses),
      financialEntities: toOptions(data?.allFinancialEntities?.nodes),
      financialAccounts: toOptions(data?.allFinancialAccounts),
      tags: toOptions(
        data?.allTags.map(({ id, name, namePath }) => ({
          id,
          name: [...(namePath ?? []), name].join(' / '),
        })),
      ),
      names: new Map(
        [
          ...(data?.allFinancialEntities?.nodes ?? []),
          ...(data?.allFinancialAccounts ?? []),
          ...(data?.allTags ?? []),
        ].map(({ id, name }) => [id, name]),
      ),
    }),
    [data, fetching],
  );
}
