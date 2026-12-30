import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateDepreciationRecordMutation } from '../relay/__generated__/UseUpdateDepreciationRecordMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateDepreciationRecordMutation> = graphql`
  mutation UseUpdateDepreciationRecordMutation($fields: UpdateDepreciationRecordInput!) {
    updateDepreciationRecord(input: $fields) {
      __typename
      ... on CommonError {
        message
      }
      ... on DepreciationRecord {
        id
      }
    }
  }
`;

type UseUpdateDepreciationRecord = {
  fetching: boolean;
  updateDepreciationRecord: (
    variables: UseUpdateDepreciationRecordMutation['variables'],
  ) => Promise<UseUpdateDepreciationRecordMutation['response']['updateDepreciationRecord'] | void>;
};

const NOTIFICATION_ID = 'updateDepreciationRecord';

export const useUpdateDepreciationRecord = (): UseUpdateDepreciationRecord => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating depreciation record'),
    errorMessage: t('Error updating depreciation record'),
    commonErrorPath: 'updateDepreciationRecord',
    select: data => data.updateDepreciationRecord,
    successToast: { description: t('Depreciation record was updated') },
  });

  return {
    fetching,
    updateDepreciationRecord: execute,
  };
};
