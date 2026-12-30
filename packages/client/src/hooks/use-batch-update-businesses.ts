import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseBatchUpdateBusinessesMutation } from '../relay/__generated__/UseBatchUpdateBusinessesMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

export const batchUpdateBusinessesMutation: MutationNode<UseBatchUpdateBusinessesMutation> = graphql`
  mutation UseBatchUpdateBusinessesMutation(
    $businessIds: [UUID!]!
    $fields: BatchUpdateBusinessInput!
  ) {
    batchUpdateBusinesses(businessIds: $businessIds, fields: $fields) {
      id
      irsCode
    }
  }
`;

type UseBatchUpdateBusinesses = {
  fetching: boolean;
  batchUpdateBusinesses: (
    variables: UseBatchUpdateBusinessesMutation['variables'],
  ) => Promise<boolean>;
};

const NOTIFICATION_ID = 'batchUpdateBusinesses';

export const useBatchUpdateBusinesses = (): UseBatchUpdateBusinesses => {
  const { fetching, execute } = useApiMutation({
    mutation: batchUpdateBusinessesMutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating businesses'),
    errorMessage: variables =>
      t('Error updating {businessIdsCount} businesses', {
        businessIdsCount: variables.businessIds.length,
      }),
    select: () => true,
    successToast: { description: t('Businesses updated') },
  });

  const batchUpdateBusinesses = useCallback(
    async (variables: UseBatchUpdateBusinessesMutation['variables']) =>
      (await execute(variables)) ?? false,
    [execute],
  );

  return { fetching, batchUpdateBusinesses };
};
