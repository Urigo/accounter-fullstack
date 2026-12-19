import { useMemo } from 'react';
import { useQuery } from 'urql';
import { AllTagsDocument, type AllTagsQuery } from '../gql/graphql.js';
import { sortTags } from '../helpers/index.js';
import { getUrqlClient } from '../providers/urql.js';
import { useQueryErrorToast } from './use-query-error-toast.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AllTags {
    allTags {
      id
      name
      namePath
    }
  }
`;

type Tags = Array<NonNullable<AllTagsQuery['allTags']>[number]>;

type UseGetTags = {
  fetching: boolean;
  refresh: () => void;
  tags: Tags;
  selectableTags: Array<{ value: string; label: string; description?: string }>;
};

/** `pause` skips the request until it is false, for a caller that needs the list only sometimes. */
export const useGetTags = ({ pause = false }: { pause?: boolean } = {}): UseGetTags => {
  const [{ data, fetching, error }, fetch] = useQuery({
    query: AllTagsDocument,
    pause,
  });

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
    // Past the lookup cache (`lookupCacheExchange`): a refresh asks the server.
    refresh: () => fetch({ requestPolicy: 'network-only' }),
    tags,
    selectableTags,
  };
};

/**
 * Reads the tags before a tab that shows them renders, for a route loader. The answer stays in
 * the lookup cache (`lookupCacheExchange`), where the hook above finds it without a request.
 */
export function prefetchTags(): Promise<unknown> {
  return getUrqlClient().query(AllTagsDocument, {}).toPromise();
}
