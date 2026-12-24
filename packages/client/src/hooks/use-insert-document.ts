import { graphql } from 'react-relay';
import type { InsertDocumentInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInsertDocumentMutation } from '../relay/__generated__/UseInsertDocumentMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { record: InsertDocumentInput };

const mutation: MutationNode<WithVariables<UseInsertDocumentMutation, Variables>> = graphql`
  mutation UseInsertDocumentMutation($record: InsertDocumentInput!) {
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
  UseInsertDocumentMutation['response']['insertDocument'],
  { __typename: 'InsertDocumentSuccessfulResult' }
>;

type UseInsertDocument = {
  fetching: boolean;
  insertDocument: (variables: Variables) => Promise<InsertDocumentSuccessfulResult | void>;
};

const NOTIFICATION_ID = 'insertDocument';

export const useInsertDocument = (): UseInsertDocument => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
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
