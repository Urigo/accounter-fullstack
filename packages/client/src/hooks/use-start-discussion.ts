import { graphql } from 'react-relay';
import { DiscussionKind } from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseStartDiscussionMutation } from '../relay/__generated__/UseStartDiscussionMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseStartDiscussionMutation> = graphql`
  mutation UseStartDiscussionMutation($input: StartDiscussionInput!) {
    startDiscussion(input: $input) {
      id
      kind
    }
  }
`;

type StartDiscussionResult = UseStartDiscussionMutation['response']['startDiscussion'];

type UseStartDiscussion = {
  fetching: boolean;
  /** Resolves to the new discussion, or to nothing when it was not started (the user was told). */
  startDiscussion: (
    variables: UseStartDiscussionMutation['variables'],
  ) => Promise<StartDiscussionResult | void>;
};

const NOTIFICATION_ID = 'startDiscussion';

export const useStartDiscussion = (): UseStartDiscussion => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Starting discussion'),
    errorMessage: t('Error starting the discussion'),
    select: data => data.startDiscussion,
    successToast: result => ({
      description:
        result.kind === DiscussionKind.Issue ? t('Issue was opened') : t('Note was added'),
    }),
  });

  return {
    fetching,
    startDiscussion: execute,
  };
};
