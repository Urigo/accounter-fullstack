import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { handleCommonErrors } from '../helpers/error-handling.js';
import {
  claimMutationCall,
  MUTATION_DEDUPE_WINDOW_MS,
  notifyDuplicateBlocked,
} from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';
import type { UseReprocessDocumentOcrBatchReprocessDocumentsOcrMutation } from '../relay/__generated__/UseReprocessDocumentOcrBatchReprocessDocumentsOcrMutation.graphql.js';
import type { UseReprocessDocumentOcrReprocessDocumentOcrMutation } from '../relay/__generated__/UseReprocessDocumentOcrReprocessDocumentOcrMutation.graphql.js';
import { useMutation, type MutationNode } from '../relay/use-mutation.js';

const reprocessDocumentOcrMutation: MutationNode<UseReprocessDocumentOcrReprocessDocumentOcrMutation> = graphql`
  mutation UseReprocessDocumentOcrReprocessDocumentOcrMutation($documentId: UUID!) {
    reprocessDocumentOcr(documentId: $documentId) {
      __typename
      ... on ReprocessDocumentOcrSuccessfulResult {
        updatedFields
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

const batchReprocessDocumentsOcrMutation: MutationNode<UseReprocessDocumentOcrBatchReprocessDocumentsOcrMutation> = graphql`
  mutation UseReprocessDocumentOcrBatchReprocessDocumentsOcrMutation($documentIds: [UUID!]!) {
    batchReprocessDocumentsOcr(documentIds: $documentIds) {
      __typename
      ... on ReprocessDocumentOcrSuccessfulResult {
        updatedFields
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

type ReprocessResult =
  UseReprocessDocumentOcrReprocessDocumentOcrMutation['response']['reprocessDocumentOcr'];
type BatchReprocessResult =
  UseReprocessDocumentOcrBatchReprocessDocumentsOcrMutation['response']['batchReprocessDocumentsOcr'];

type UseReprocessDocumentOcr = {
  fetching: boolean;
  /** Re-run OCR for one document and report which of its blank fields were filled. */
  reprocessDocumentOcr: (documentId: string) => Promise<ReprocessResult | void>;
  /** Re-run OCR for several documents. Each is processed independently server-side. */
  batchReprocessDocumentsOcr: (documentIds: string[]) => Promise<BatchReprocessResult | void>;
};

const NOTIFICATION_ID = 'reprocessDocumentOcr';

/**
 * OCR takes tens of seconds per document, so the loading toast is the only feedback for most of the
 * call — and a pass that legitimately extracts nothing looks identical to a failure unless it says
 * so. `updatedFields` is reported in the toast for exactly that reason.
 */
export const useReprocessDocumentOcr = (): UseReprocessDocumentOcr => {
  const [{ fetching: fetchingSingle }, mutateSingle] = useMutation(reprocessDocumentOcrMutation);
  const [{ fetching: fetchingBatch }, mutateBatch] = useMutation(
    batchReprocessDocumentsOcrMutation,
  );

  const reprocessDocumentOcr = useCallback(
    async (documentId: string) => {
      const message = t('Error re-running OCR for document ID [{documentId}]', { documentId });
      const notificationId = `${NOTIFICATION_ID}-${documentId}`;

      // Every run is a paid OCR call, so a repeat is blocked for the window — after a failure too:
      // the server reports any error as a `CommonError`, including one after OCR already ran.
      const release = claimMutationCall(
        reprocessDocumentOcrMutation,
        { documentId },
        MUTATION_DEDUPE_WINDOW_MS,
      );
      if (!release) {
        notifyDuplicateBlocked(notificationId);
        return void 0;
      }

      toast.loading(t('Re-running OCR'), {
        id: notificationId,
        description: t('Reading the stored file again — this can take a while'),
      });
      try {
        const res = await mutateSingle({ documentId });
        const data = handleCommonErrors(res, message, notificationId);
        if (data) {
          const result = data.reprocessDocumentOcr;
          if (result.__typename !== 'ReprocessDocumentOcrSuccessfulResult') {
            throw new Error(
              result.__typename === 'CommonError' ? serverText(result.message) : message,
            );
          }
          if (result.updatedFields.length === 0) {
            toast.warning(t('Nothing extracted'), {
              id: notificationId,
              description: t('OCR ran, but found nothing this document was missing'),
              duration: 100_000,
              closeButton: true,
            });
          } else {
            toast.success(t('Success'), {
              id: notificationId,
              description: t('Filled in {fields}', { fields: result.updatedFields.join(', ') }),
            });
          }
          return result;
        }
      } catch (e) {
        console.error(`${message}: ${e}`);
        toast.error(t('Error'), {
          id: notificationId,
          description: e instanceof Error ? e.message : message,
          duration: 100_000,
          closeButton: true,
        });
      } finally {
        release(true);
      }
      return void 0;
    },
    [mutateSingle],
  );

  const batchReprocessDocumentsOcr = useCallback(
    async (documentIds: string[]) => {
      const message = t('Error re-running OCR');
      // A fixed id for the batch: joining every UUID could grow unbounded.
      const notificationId = `${NOTIFICATION_ID}-batch`;

      // As for a single document: even an all-failed batch may have paid for OCR.
      const release = claimMutationCall(
        batchReprocessDocumentsOcrMutation,
        { documentIds },
        MUTATION_DEDUPE_WINDOW_MS,
      );
      if (!release) {
        notifyDuplicateBlocked(notificationId);
        return void 0;
      }

      toast.loading(
        t('Re-running OCR for {documentIdsCount} documents', {
          documentIdsCount: documentIds.length,
        }),
        {
          id: notificationId,
          description: t('Reading the stored files again — this can take a while'),
        },
      );
      try {
        const res = await mutateBatch({ documentIds });
        const data = handleCommonErrors(res, message, notificationId);
        if (data) {
          const results = data.batchReprocessDocumentsOcr;
          const failures = results.filter(result => result.__typename === 'CommonError');

          // Every document failed — surface the combined message through the error branch below.
          if (failures.length > 0 && failures.length === results.length) {
            throw new Error(failures.map(failure => serverText(failure.message)).join('\n'));
          }

          const enriched = results.filter(
            result =>
              result.__typename === 'ReprocessDocumentOcrSuccessfulResult' &&
              result.updatedFields.length > 0,
          );

          if (failures.length > 0) {
            toast.warning(t('Partial success'), {
              id: notificationId,
              description: t('{done}/{total} documents were updated. {failed} failed.', {
                done: enriched.length,
                total: results.length,
                failed: failures.length,
              }),
              duration: 100_000,
              closeButton: true,
            });
          } else {
            toast.success(t('Success'), {
              id: notificationId,
              description: t('{done}/{total} documents were updated', {
                done: enriched.length,
                total: results.length,
              }),
            });
          }
          return results;
        }
      } catch (e) {
        console.error(`${message}: ${e}`);
        toast.error(t('Error'), {
          id: notificationId,
          description: e instanceof Error ? e.message : message,
          duration: 100_000,
          closeButton: true,
        });
      } finally {
        release(true);
      }
      return void 0;
    },
    [mutateBatch],
  );

  return {
    fetching: fetchingSingle || fetchingBatch,
    reprocessDocumentOcr,
    batchReprocessDocumentsOcr,
  };
};
