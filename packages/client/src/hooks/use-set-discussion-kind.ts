import {
  DiscussionKind,
  SetDiscussionKindDocument,
  type SetDiscussionKindMutation,
  type SetDiscussionKindMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetDiscussionKind($discussionId: UUID!, $kind: DiscussionKind!) {
    setDiscussionKind(discussionId: $discussionId, kind: $kind) {
      id
    }
  }
`;

type SetDiscussionKindResult = SetDiscussionKindMutation['setDiscussionKind'];

type UseSetDiscussionKind = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when its kind was not changed (the user was told). */
  setDiscussionKind: (
    variables: SetDiscussionKindMutationVariables,
  ) => Promise<SetDiscussionKindResult | void>;
};

const NOTIFICATION_ID = 'setDiscussionKind';

// A toggle between two kinds, safe to repeat: no dedupe, so note, issue, note goes through.
export const useSetDiscussionKind = (): UseSetDiscussionKind => {
  const { fetching, execute } = useApiMutation({
    document: SetDiscussionKindDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.discussionId}`,
    loadingMessage: t('Changing discussion kind'),
    errorMessage: t('Error changing the discussion kind'),
    select: data => data.setDiscussionKind,
    successToast: (_result, variables) => ({
      description:
        variables.kind === DiscussionKind.Issue ? t('It is now an issue') : t('It is now a note'),
    }),
  });

  return {
    fetching,
    setDiscussionKind: execute,
  };
};
