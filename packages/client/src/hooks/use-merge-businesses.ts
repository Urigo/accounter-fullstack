import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseMergeBusinessesMutation } from '../relay/__generated__/UseMergeBusinessesMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseMergeBusinessesMutation> = graphql`
  mutation UseMergeBusinessesMutation($targetBusinessId: UUID!, $businessIdsToMerge: [UUID!]!) {
    mergeBusinesses(targetBusinessId: $targetBusinessId, businessIdsToMerge: $businessIdsToMerge) {
      __typename
      id
    }
  }
`;

type UseMergeBusinesses = {
  fetching: boolean;
  mergeBusinesses: (variables: UseMergeBusinessesMutation['variables']) => Promise<string | void>;
};

const NOTIFICATION_ID = 'mergeBusinesses';

export const useMergeBusinesses = (): UseMergeBusinesses => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.targetBusinessId}`,
    loadingMessage: t('Merging Businesses'),
    errorMessage: variables =>
      t('Error merging into business ID [{targetBusinessId}]', {
        targetBusinessId: variables.targetBusinessId,
      }),
    select: data => data.mergeBusinesses.id,
    successToast: { description: t('Businesses merged') },
  });

  return {
    fetching,
    mergeBusinesses: execute,
  };
};
