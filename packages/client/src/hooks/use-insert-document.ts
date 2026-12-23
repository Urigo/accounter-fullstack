import {
  InsertDocumentDocument,
  type InsertDocumentMutation,
  type InsertDocumentMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation InsertDocument($record: InsertDocumentInput!) {
    insertDocument(record: $record) {
      __typename
      ... on InsertDocumentSuccessfulResult {
        document {
          id
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type InsertDocumentSuccessfulResult = Extract<
  InsertDocumentMutation['insertDocument'],
  { __typename: 'InsertDocumentSuccessfulResult' }
>;

type UseInsertDocument = {
  fetching: boolean;
  insertDocument: (
    variables: InsertDocumentMutationVariables,
  ) => Promise<InsertDocumentSuccessfulResult | void>;
};

const NOTIFICATION_ID = 'insertDocument';

export const useInsertDocument = (): UseInsertDocument => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    document: InsertDocumentDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Adding document'),
    errorMessage: variables =>
      t('Error inserting document to charge ID [{chargeId}]', {
        chargeId: String(variables.record.chargeId),
      }),
    commonErrorPath: 'insertDocument',
    select: data => data.insertDocument,
    successToast: { description: t('Document added') },
  });

  return {
    fetching,
    insertDocument: execute,
  };
};
