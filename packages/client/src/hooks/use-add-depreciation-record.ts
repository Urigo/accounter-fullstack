import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddDepreciationRecordMutation } from '../relay/__generated__/UseAddDepreciationRecordMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddDepreciationRecordMutation> = graphql`
  mutation UseAddDepreciationRecordMutation($fields: InsertDepreciationRecordInput!) {
    insertDepreciationRecord(input: $fields) {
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

type UseAddDepreciationRecord = {
  fetching: boolean;
  addDepreciationRecord: (
    variables: UseAddDepreciationRecordMutation['variables'],
  ) => Promise<UseAddDepreciationRecordMutation['response']['insertDepreciationRecord'] | void>;
};

const NOTIFICATION_ID = 'insertDepreciationRecord';

export const useAddDepreciationRecord = (): UseAddDepreciationRecord => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Adding depreciation record'),
    errorMessage: t('Error adding depreciation record'),
    commonErrorPath: 'insertDepreciationRecord',
    select: data => data.insertDepreciationRecord,
    successToast: { description: t('Depreciation record was added') },
  });

  return {
    fetching,
    addDepreciationRecord: execute,
  };
};
