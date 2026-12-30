import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { notifyDiscussionsChanged } from '../components/charges/discussions/discussion-changes.js';
import {
  discussionsToDeleteMismatch,
  isDiscussionsChanged,
  type DiscussionsChanged,
} from '../helpers/discussions-to-delete.js';
import { t } from '../i18n/index.js';
import type { UseDeleteDocumentMutation } from '../relay/__generated__/UseDeleteDocumentMutation.graphql.js';
import { useMutation, type MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteDocumentMutation> = graphql`
  mutation UseDeleteDocumentMutation($documentId: UUID!, $discussionsToDelete: Int) {
    deleteDocument(documentId: $documentId, discussionsToDelete: $discussionsToDelete) {
      success
      chargeId
      deletedChargeId
    }
  }
`;

type DeleteDocumentResult = UseDeleteDocumentMutation['response']['deleteDocument'];

/** A document of a batch delete, with the number of its discussions the delete may take. */
export type DocumentToDelete = Pick<
  UseDeleteDocumentMutation['variables'],
  'documentId' | 'discussionsToDelete'
>;

/** A document of a batch the server refused because its discussions are not the number sent. */
export type DocumentDiscussionsChanged = { documentId: string; discussions: number };

export type BatchDeleteDocumentsResult = {
  deleted: number;
  failed: number;
  /** Not deleted and not reported as failed: for the dialog to show their new number and ask again */
  discussionsChanged: DocumentDiscussionsChanged[];
};

type UseDeleteDocument = {
  fetching: boolean;
  /**
   * Resolves to the result once the document is deleted, and to nothing when the delete failed
   * (already reported). When the discussions of a document with no charge are not
   * `discussionsToDelete`, nothing is deleted and nothing reported: it resolves to the actual
   * number, for the dialog to show and ask again.
   */
  deleteDocument: (
    variables: UseDeleteDocumentMutation['variables'],
  ) => Promise<DeleteDocumentResult | DiscussionsChanged | void>;
  /**
   * Delete several documents, reporting once for the batch rather than once per document.
   *
   * There is no batch delete mutation server-side, so this issues one request per id, each with its
   * own `discussionsToDelete`. They are sequential on purpose: deleting a charge's last document
   * deletes the charge too, and letting several of those race would have them fighting over the
   * same charge rows.
   *
   * Resolves to nothing when no document was deleted and none was refused for its discussions.
   */
  batchDeleteDocuments: (
    documents: DocumentToDelete[],
  ) => Promise<BatchDeleteDocumentsResult | void>;
};

const NOTIFICATION_ID = 'deleteDocument';

export const useDeleteDocument = (): UseDeleteDocument => {
  // TODO: add authentication
  // TODO: add local data delete method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.documentId}`,
    loadingMessage: t('Deleting Document'),
    errorMessage: variables =>
      t('Error deleting document ID [{documentId}]', { documentId: variables.documentId }),
    select: (data): DeleteDocumentResult | DiscussionsChanged => {
      if (data.deleteDocument.success === false) {
        throw new Error('Unsuccessful deletion');
      }
      return data.deleteDocument;
    },
    refusal: error => {
      const discussions = discussionsToDeleteMismatch(error);
      return discussions === null ? undefined : { discussionsChanged: discussions };
    },
    successToast: result => ({
      description:
        !isDiscussionsChanged(result) && result.deletedChargeId
          ? t('Document was deleted, along with its now-empty charge')
          : t('Document was deleted'),
    }),
  });

  // The batch path deliberately does not go through `useApiMutation`: that hook is one call, one
  // toast, and a bulk delete of twenty documents would stack twenty notifications. Fanning out here
  // keeps a single loading toast that resolves into one summary.
  const [, mutate] = useMutation(mutation);

  const batchDeleteDocuments = useCallback(
    async (documents: DocumentToDelete[]) => {
      const message = t('Error deleting documents');
      const notificationId = `${NOTIFICATION_ID}-batch`;
      toast.loading(
        t('Deleting {documentsCount} documents', { documentsCount: documents.length }),
        { id: notificationId },
      );
      try {
        let deleted = 0;
        // Whether a deleted document took discussions with it (one with no charge).
        let removedDiscussions = false;
        const failures: string[] = [];
        const discussionsChanged: DocumentDiscussionsChanged[] = [];
        for (const { documentId, discussionsToDelete } of documents) {
          try {
            const res = await mutate({ documentId, discussionsToDelete });
            const discussions = discussionsToDeleteMismatch(res.error);
            if (discussions !== null) {
              discussionsChanged.push({ documentId, discussions });
            } else if (res.error || res.data?.deleteDocument.success === false) {
              failures.push(documentId);
            } else {
              deleted += 1;
              removedDiscussions ||= (discussionsToDelete ?? 0) > 0;
            }
          } catch (e) {
            console.error(`Error deleting document ID [${documentId}]: ${e}`);
            failures.push(documentId);
          }
        }

        if (removedDiscussions) {
          // Discussions went with the documents: the open-issues counts read again, once.
          notifyDiscussionsChanged();
        }
        if (deleted === 0 && discussionsChanged.length === 0) {
          throw new Error(
            t('None of the {count} documents could be deleted', { count: documents.length }),
          );
        }
        if (deleted === 0 && failures.length === 0) {
          // Every document was refused for its discussions: the dialog asks again, nothing to report.
          toast.dismiss(notificationId);
        } else if (failures.length > 0 || discussionsChanged.length > 0) {
          const changed =
            discussionsChanged.length > 0
              ? ' ' +
                t('{count} wait for you to confirm their discussions again.', {
                  count: discussionsChanged.length,
                })
              : '';
          toast.warning(t('Partial success'), {
            id: notificationId,
            description: `${t('{deleted}/{total} documents deleted.', { deleted, total: documents.length })}${
              failures.length > 0 ? ` ${t('{count} failed.', { count: failures.length })}` : ''
            }${changed}`,
            duration: 100_000,
            closeButton: true,
          });
        } else {
          toast.success(t('Success'), {
            id: notificationId,
            description: t('{deleted} documents were deleted', { deleted }),
          });
        }
        return { deleted, failed: failures.length, discussionsChanged };
      } catch (e) {
        console.error(`${message}: ${e}`);
        toast.error(t('Error'), {
          id: notificationId,
          description: e instanceof Error ? e.message : message,
          duration: 100_000,
          closeButton: true,
        });
      }
      return void 0;
    },
    [mutate],
  );

  const deleteDocument = useCallback(
    async (variables: UseDeleteDocumentMutation['variables']) => {
      const result = await execute(variables);
      if (result && !isDiscussionsChanged(result) && (variables.discussionsToDelete ?? 0) > 0) {
        // A document with no charge took its discussions with it: the open-issues counts read
        // again. A document in a charge passes none, since its discussions move up to the charge
        // and the counts stay as they were.
        notifyDiscussionsChanged();
      }
      return result;
    },
    [execute],
  );

  return {
    fetching,
    deleteDocument,
    batchDeleteDocuments,
  };
};
