import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddTagMutation } from '../relay/__generated__/UseAddTagMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddTagMutation> = graphql`
  mutation UseAddTagMutation($tagName: String!, $parentTag: UUID) {
    addTag(name: $tagName, parentId: $parentTag)
  }
`;

type UseAddTag = {
  fetching: boolean;
  addTag: (variables: UseAddTagMutation['variables']) => Promise<void>;
};

const NOTIFICATION_ID = 'addTag';

export const useAddTag = (): UseAddTag => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.tagName}`,
    loadingMessage: t('Adding tag'),
    errorMessage: variables =>
      t('Error adding new tag [{tagName}]', { tagName: variables.tagName }),
    select: () => void 0,
    successToast: (_result, variables) => ({
      description: t('"{tagName}" tag was successfully added', { tagName: variables.tagName }),
    }),
  });

  return {
    fetching,
    addTag: execute,
  };
};
