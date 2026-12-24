import { graphql } from 'react-relay';
import type { UpdateDocumentFieldsInput } from '../gql/schema-types.js';
import { t } from '../i18n/index.js';
import type { UseUpdateDocumentMutation } from '../relay/__generated__/UseUpdateDocumentMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { documentId: string; fields: Partial<UpdateDocumentFieldsInput> };

const mutation: MutationNode<WithVariables<UseUpdateDocumentMutation, Variables>> = graphql`
  mutation UseUpdateDocumentMutation($documentId: UUID!, $fields: UpdateDocumentFieldsInput!) {
    updateDocument(documentId: $documentId, fields: $fields) {
      __typename
      ... on CommonError {
        message
      }
      ... on UpdateDocumentSuccessfulResult {
        document {
          id
        }
        deletedChargeId
      }
    }
  }
`;

type UpdateDocumentSuccessfulResult = Extract<
  UseUpdateDocumentMutation['response']['updateDocument'],
  { __typename: 'UpdateDocumentSuccessfulResult' }
>;

type UseUpdateDocument = {
  fetching: boolean;
  updateDocument: (variables: Variables) => Promise<UpdateDocumentSuccessfulResult | void>;
};

const NOTIFICATION_ID = 'updateDocument';

export const useUpdateDocument = (): UseUpdateDocument => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.documentId}`,
    loadingMessage: t('Updating document'),
    errorMessage: variables =>
      t('Error updating document ID [{documentId}]', { documentId: variables.documentId }),
    commonErrorPath: 'updateDocument',
    select: data => data.updateDocument,
    successToast: { description: t('Document updated') },
  });

  return {
    fetching,
    updateDocument: execute,
  };
};
