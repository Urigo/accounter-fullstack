import {
  AddDepreciationRecordDocument,
  type AddDepreciationRecordMutation,
  type AddDepreciationRecordMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddDepreciationRecord($fields: InsertDepreciationRecordInput!) {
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
    variables: AddDepreciationRecordMutationVariables,
  ) => Promise<AddDepreciationRecordMutation['insertDepreciationRecord'] | void>;
};

const NOTIFICATION_ID = 'insertDepreciationRecord';

export const useAddDepreciationRecord = (): UseAddDepreciationRecord => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    document: AddDepreciationRecordDocument,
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
