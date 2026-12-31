import { graphql } from 'react-relay';
import { DiscussionKind } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import type { UseSetDiscussionKindMutation } from '../relay/__generated__/UseSetDiscussionKindMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetDiscussionKindMutation> = graphql`
  mutation UseSetDiscussionKindMutation($discussionId: UUID!, $kind: DiscussionKind!) {
    setDiscussionKind(discussionId: $discussionId, kind: $kind) {
      id
    }
  }
`;

type SetDiscussionKindResult = UseSetDiscussionKindMutation['response']['setDiscussionKind'];

type UseSetDiscussionKind = {
  fetching: boolean;
  /** Resolves to the discussion, or to nothing when its kind was not changed (the user was told). */
  setDiscussionKind: (
    variables: UseSetDiscussionKindMutation['variables'],
  ) => Promise<SetDiscussionKindResult | void>;
};

const NOTIFICATION_ID = 'setDiscussionKind';

// A toggle between two kinds, safe to repeat: no dedupe, so note, issue, note goes through.
export const useSetDiscussionKind = (): UseSetDiscussionKind => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
