import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteDepreciationRecordMutation } from '../relay/__generated__/UseDeleteDepreciationRecordMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteDepreciationRecordMutation> = graphql`
  mutation UseDeleteDepreciationRecordMutation($depreciationRecordId: UUID!) {
    deleteDepreciationRecord(depreciationRecordId: $depreciationRecordId)
  }
`;

type UseDeleteDepreciationRecord = {
  fetching: boolean;
  deleteDepreciationRecord: (
    variables: UseDeleteDepreciationRecordMutation['variables'],
  ) => Promise<UseDeleteDepreciationRecordMutation['response']['deleteDepreciationRecord'] | void>;
};

const NOTIFICATION_ID = 'deleteDepreciationRecord';

export const useDeleteDepreciationRecord = (): UseDeleteDepreciationRecord => {
  // TODO: add authentication
  // TODO: add local data delete method after delete

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.depreciationRecordId}`,
    loadingMessage: t('Deleting depreciation record'),
    errorMessage: t('Error deleting depreciation record'),
    select: data => data.deleteDepreciationRecord,
    successToast: { description: t('Depreciation record was deleted') },
  });

  return {
    fetching,
    deleteDepreciationRecord: execute,
  };
};
