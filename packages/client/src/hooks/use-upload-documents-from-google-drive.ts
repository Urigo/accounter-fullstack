import { toast } from 'sonner';
import { NewDocumentsList } from '../components/common/new-documents-list.js';
import {
  UploadDocumentsFromGoogleDriveDocument,
  type NewFetchedDocumentFieldsFragmentDoc,
  type UploadDocumentsFromGoogleDriveMutation,
  type UploadDocumentsFromGoogleDriveMutationVariables,
} from '../gql/graphql.js';
import type { FragmentType } from '../gql/index.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UploadDocumentsFromGoogleDrive(
    $sharedFolderUrl: String!
    $chargeId: UUID
    $isSensitive: Boolean
  ) {
    batchUploadDocumentsFromGoogleDrive(
      sharedFolderUrl: $sharedFolderUrl
      chargeId: $chargeId
      isSensitive: $isSensitive
    ) {
      ... on CommonError {
        message
      }
      ... on UploadDocumentSuccessfulResult {
        document {
          id
          ...NewFetchedDocumentFields
        }
      }
    }
  }
`;

type UploadDocumentsFromGoogleDrive =
  UploadDocumentsFromGoogleDriveMutation['batchUploadDocumentsFromGoogleDrive'];

/** The documents that actually uploaded — per-file failures are dropped from the batch. */
type UploadedDocuments = FragmentType<typeof NewFetchedDocumentFieldsFragmentDoc>[];

type UseUploadDocumentsFromGoogleDrive = {
  uploading: boolean;
  uploadDocumentsFromGoogleDrive: (
    variables: UploadDocumentsFromGoogleDriveMutationVariables,
  ) => Promise<UploadedDocuments | void>;
};

const NOTIFICATION_ID = 'uploadDocumentsFromGoogleDrive';

export const useUploadDocumentsFromGoogleDrive = (): UseUploadDocumentsFromGoogleDrive => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching: uploading, execute } = useApiMutation({
    document: UploadDocumentsFromGoogleDriveDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Uploading Documents'),
    errorMessage: t('Error uploading documents'),
    commonErrorPath: 'batchUploadDocumentsFromGoogleDrive',
    select: data =>
      (
        data.batchUploadDocumentsFromGoogleDrive.filter(
          singleRes => !('message' in singleRes) && 'document' in singleRes,
        ) as Extract<
          UploadDocumentsFromGoogleDrive[number],
          { __typename?: 'UploadDocumentSuccessfulResult' }
        >[]
      ).map(({ document }) => document as FragmentType<typeof NewFetchedDocumentFieldsFragmentDoc>),
    successToast: documents => ({
      title: t('Upload Successful'),
      description:
        documents.length > 0
          ? NewDocumentsList({ data: documents })
          : t('No successful document uploads'),
      duration: documents.length > 0 ? Infinity : 5000,
      dismissible: true,
      closeButton: true,
    }),
    // A per-file failure doesn't fail the batch, so it gets a toast of its own — raised after the
    // success notification, so sonner stacks it in front rather than behind.
    onSuccess: (_documents, _variables, data) => {
      const failures = data.batchUploadDocumentsFromGoogleDrive.filter(
        singleRes => 'message' in singleRes,
      );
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
    errorToast: { duration: Infinity },
  });

  return {
    uploading,
    uploadDocumentsFromGoogleDrive: execute,
  };
};
