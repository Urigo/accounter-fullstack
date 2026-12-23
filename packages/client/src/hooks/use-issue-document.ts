import { useCallback } from 'react';
import {
  IssueGreenInvoiceDocumentDocument,
  type IssueGreenInvoiceDocumentMutation,
  type IssueGreenInvoiceDocumentMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';
import { notifyDocumentIssued } from './use-on-document-issued.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation IssueGreenInvoiceDocument(
    $input: DocumentIssueInput!
    $emailContent: String
    $attachment: Boolean
    $chargeId: UUID
  ) {
    issueGreenInvoiceDocument(
      input: $input
      emailContent: $emailContent
      attachment: $attachment
      chargeId: $chargeId
    ) {
      id
    }
  }
`;

type IssueGreenInvoiceDocument = IssueGreenInvoiceDocumentMutation['issueGreenInvoiceDocument'];

type UseIssueDocument = {
  fetching: boolean;
  issueDocument: (
    variables: IssueGreenInvoiceDocumentMutationVariables,
  ) => Promise<IssueGreenInvoiceDocument | void>;
};

const NOTIFICATION_ID = 'issueDocument';

export const useIssueDocument = (): UseIssueDocument => {
  // TODO: add authentication
  // TODO: add local caching/optimization if needed

  const { fetching, execute } = useApiMutation({
    document: IssueGreenInvoiceDocumentDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Issuing document...'),
    errorMessage: t('Error issuing document'),
    commonErrorPath: 'issueGreenInvoiceDocument',
    select: data => data.issueGreenInvoiceDocument,
    successToast: { description: t('Document issued successfully'), duration: 3000 },
  });

  const issueDocument = useCallback(
    async (variables: IssueGreenInvoiceDocumentMutationVariables) => {
      const issued = await execute(variables);
      if (issued) {
        notifyDocumentIssued();
      }
      return issued;
    },
    [execute],
  );

  return {
    fetching,
    issueDocument,
  };
};
