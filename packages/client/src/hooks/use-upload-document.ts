import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseUploadDocumentMutation } from '../relay/__generated__/UseUploadDocumentMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = { file: File | Blob; chargeId?: string | null };

const mutation: MutationNode<WithVariables<UseUploadDocumentMutation, Variables>> = graphql`
  mutation UseUploadDocumentMutation($file: FileScalar!, $chargeId: UUID) {
    uploadDocument(file: $file, chargeId: $chargeId) {
      __typename
      ... on UploadDocumentSuccessfulResult {
        document {
          id
          charge {
            id
          }
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type UploadDocumentSuccessfulResult = Extract<
  UseUploadDocumentMutation['response']['uploadDocument'],
  { __typename: 'UploadDocumentSuccessfulResult' }
>;

type UseUploadDocument = {
  fetching: boolean;
  uploadDocument: (variables: Variables) => Promise<UploadDocumentSuccessfulResult | void>;
};

const NOTIFICATION_ID = 'uploadDocument';

export const useUploadDocument = (): UseUploadDocument => {
  // TODO: add authentication
  // TODO: add local data update method after upload

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Uploading Document'),
    errorMessage: variables =>
      variables.chargeId
        ? t('Error uploading document to charge ID [{chargeId}]', { chargeId: variables.chargeId })
        : t('Error uploading document'),
    commonErrorPath: 'uploadDocument',
    select: data => data.uploadDocument,
    successToast: { description: t('Document was added') },
  });

  return {
    fetching,
    uploadDocument: execute,
  };
};
