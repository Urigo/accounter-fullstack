import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { sortTags } from '../helpers/index.js';
import type {
  UseGetTagsQuery,
  UseGetTagsQuery$data,
} from '../relay/__generated__/UseGetTagsQuery.graphql.js';
import { prefetchLookup, useLookupQuery } from '../relay/lookup-query.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

const query = graphql`
  query UseGetTagsQuery {
    allTags {
      id
      name
      namePath
    }
  }
`;

type Tags = ReadonlyArray<UseGetTagsQuery$data['allTags'][number]>;

type UseGetTags = {
  fetching: boolean;
  refresh: () => void;
  tags: Tags;
  selectableTags: Array<{ value: string; label: string; description?: string }>;
};

/** `pause` skips the request until it is false, for a caller that needs the list only sometimes. */
export const useGetTags = ({ pause = false }: { pause?: boolean } = {}): UseGetTags => {
  const [{ data, fetching, error }, refresh] = useLookupQuery<UseGetTagsQuery>(
    query,
    {},
    { pause },
  );

  useQueryErrorToast(error, 'tags');

  const tags = useMemo(() => {
    return sortTags(data?.allTags ?? []);
  }, [data]);

  const selectableTags = useMemo(() => {
    return tags.map(entity => ({
      value: entity.id,
      label: entity.name,
      description: entity.namePath ? entity.namePath.join(' > ') : undefined,
    }));
  }, [tags]);

  return {
    fetching,
    refresh,
    tags,
    selectableTags,
  };
};

/**
 * Starts reading the tags before a tab that shows them renders, for a route loader. The
 * hook above shares the answer.
 */
export function prefetchTags(): Promise<void> {
  return prefetchLookup<UseGetTagsQuery>(query, {});
}
