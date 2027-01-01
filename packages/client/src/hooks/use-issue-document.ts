import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseIssueDocumentMutation } from '../relay/__generated__/UseIssueDocumentMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';
import { notifyDocumentIssued } from './use-on-document-issued.js';

const mutation: MutationNode<UseIssueDocumentMutation> = graphql`
  mutation UseIssueDocumentMutation(
    $input: DocumentIssueInput!
    $emailContent: String
    $attachment: Boolean
    $sendEmail: Boolean!
    $chargeId: UUID
  ) {
    issueGreenInvoiceDocument(
      input: $input
      emailContent: $emailContent
      attachment: $attachment
      sendEmail: $sendEmail
      chargeId: $chargeId
    ) {
      id
    }
  }
`;

type IssueGreenInvoiceDocument = UseIssueDocumentMutation['response']['issueGreenInvoiceDocument'];

type UseIssueDocument = {
  fetching: boolean;
  issueDocument: (
    variables: UseIssueDocumentMutation['variables'],
  ) => Promise<IssueGreenInvoiceDocument | void>;
};

const NOTIFICATION_ID = 'issueDocument';

/**
 * Issues a document, which cannot be taken back. Only for the issue form's last dialog, which has a
 * person look at it first.
 */
export const useIssueDocument = (): UseIssueDocument => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Issuing document...'),
    errorMessage: t('Error issuing document'),
    commonErrorPath: 'issueGreenInvoiceDocument',
    select: data => data.issueGreenInvoiceDocument,
    successToast: { description: t('Document issued successfully'), duration: 3000 },
  });

  const issueDocument = useCallback(
    async (variables: UseIssueDocumentMutation['variables']) => {
      const issued = await execute(variables);
      // Also when it failed: it may have been issued, and only the answer lost
      notifyDocumentIssued();
      return issued;
    },
    [execute],
  );

  return {
    fetching,
    issueDocument,
  };
};
