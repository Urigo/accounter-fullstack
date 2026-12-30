import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCloseDocumentMutation } from '../relay/__generated__/UseCloseDocumentMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCloseDocumentMutation> = graphql`
  mutation UseCloseDocumentMutation($documentId: UUID!) {
    closeDocument(id: $documentId)
  }
`;

type UseCloseDocument = {
  fetching: boolean;
  closeDocument: (variables: UseCloseDocumentMutation['variables']) => Promise<boolean>;
};

const NOTIFICATION_ID = 'closeDocument';

export const useCloseDocument = (): UseCloseDocument => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.documentId}`,
    loadingMessage: t('Closing Document...'),
    errorMessage: variables =>
      t('Error closing document ID [{documentId}]', { documentId: variables.documentId }),
    commonErrorPath: 'closeDocument',
    select: data => data.closeDocument,
    successToast: { description: t('Document closed') },
  });

  const closeDocument = useCallback(
    async (variables: UseCloseDocumentMutation['variables']) => (await execute(variables)) ?? false,
    [execute],
  );

  return {
    fetching,
    closeDocument,
  };
};
