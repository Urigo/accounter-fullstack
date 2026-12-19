import { AddTagDocument, type AddTagMutationVariables } from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddTag($tagName: String!, $parentTag: UUID) {
    addTag(name: $tagName, parentId: $parentTag)
  }
`;

type UseAddTag = {
  fetching: boolean;
  addTag: (variables: AddTagMutationVariables) => Promise<void>;
};

const NOTIFICATION_ID = 'addTag';

export const useAddTag = (): UseAddTag => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    document: AddTagDocument,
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
