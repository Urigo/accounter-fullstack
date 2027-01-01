import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { NewDocumentsList, type NewDocument } from '../components/common/new-documents-list.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseUploadMultipleDocumentsMutation } from '../relay/__generated__/UseUploadMultipleDocumentsMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

type Variables = {
  documents: (File | Blob)[];
  chargeId?: string | null;
  isSensitive?: boolean | null;
};

const mutation: MutationNode<WithVariables<UseUploadMultipleDocumentsMutation, Variables>> =
  graphql`
    mutation UseUploadMultipleDocumentsMutation(
      $documents: [FileScalar!]!
      $chargeId: UUID
      $isSensitive: Boolean
    ) {
      batchUploadDocuments(documents: $documents, chargeId: $chargeId, isSensitive: $isSensitive) {
        ... on CommonError {
          message
        }
        ... on UploadDocumentSuccessfulResult {
          document {
            id
            charge {
              id
              userDescription
              counterparty {
                id
                name
              }
            }
            possibleDuplicates {
              reasons
              document {
                id
                documentType
                charge {
                  id
                }
                ... on FinancialDocument {
                  serialNumber
                  date
                  amount {
                    formatted
                  }
                }
              }
            }
          }
        }
      }
    }
  `;

type UploadMultipleDocuments =
  UseUploadMultipleDocumentsMutation['response']['batchUploadDocuments'];

/** The documents that actually uploaded — per-file failures are dropped from the batch. */
export type UploadedDocuments = readonly NewDocument[];

type UseUploadMultipleDocuments = {
  uploading: boolean;
  uploadMultipleDocuments: (variables: Variables) => Promise<UploadedDocuments | void>;
};

const NOTIFICATION_ID = 'uploadMultipleDocuments';

export const useUploadMultipleDocuments = (): UseUploadMultipleDocuments => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching: uploading, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Uploading Documents'),
    errorMessage: t('Error uploading documents'),
    commonErrorPath: 'batchUploadDocuments',
    select: data =>
      (
        data.batchUploadDocuments.filter(
          singleRes => !('message' in singleRes) && 'document' in singleRes,
        ) as Extract<
          UploadMultipleDocuments[number],
          { __typename?: 'UploadDocumentSuccessfulResult' }
        >[]
      ).map(({ document }) => document as NewDocument),
    successToast: documents => ({
      title: t('Upload Successful'),
      description:
        documents.length > 0
          ? NewDocumentsList({ data: documents })
          : t('No successful document uploads'),
      duration: documents.length > 0 ? Infinity : 5000,
      closeButton: true,
    }),
    // A per-file failure doesn't fail the batch, so it gets a toast of its own — raised after the
    // success notification, so sonner stacks it in front rather than behind.
    onSuccess: (_documents, _variables, data) => {
      const failures = data.batchUploadDocuments.filter(singleRes => 'message' in singleRes);
      if (failures.length === 0) {
        return;
      }
      for (const failure of failures) {
        console.error(`Error uploading document: ${failure.message}`);
      }
      toast.error(t('Some files failed to upload'), {
        duration: 100_000,
        closeButton: true,
      });
    },
  });

  return {
    uploading,
    uploadMultipleDocuments: execute,
  };
};
