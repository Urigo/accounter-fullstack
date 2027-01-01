import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseIssueMonthlyDocumentsMutation } from '../relay/__generated__/UseIssueMonthlyDocumentsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';
import { notifyDocumentIssued } from './use-on-document-issued.js';

const mutation: MutationNode<UseIssueMonthlyDocumentsMutation> = graphql`
  mutation UseIssueMonthlyDocumentsMutation($generateDocumentsInfo: [DocumentIssueInput!]!) {
    issueGreenInvoiceDocuments(generateDocumentsInfo: $generateDocumentsInfo) {
      success
      errors
    }
  }
`;

type UseIssueMonthlyDocuments = {
  fetching: boolean;
  issueDocuments: (variables: UseIssueMonthlyDocumentsMutation['variables']) => Promise<void>;
};

const NOTIFICATION_ID = 'issue-monthly-documents';

export const useIssueMonthlyDocuments = (): UseIssueMonthlyDocuments => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Issuing documents'),
    errorMessage: t('Error issuing monthly documents'),
    select: data => {
      const result = data.issueGreenInvoiceDocuments;
      if (!result?.success) {
        if (result?.errors) {
          console.error(result.errors);
        }
        throw new Error('Documents were not issued');
      }
      return result.errors ?? [];
    },
    // The server answers `success` even when some of the documents, or all of them, failed.
    successToast: (failures, { generateDocumentsInfo }) => {
      const issued = generateDocumentsInfo.length - failures.length;
      return failures.length === 0
        ? { description: t('Documents issued successfully') }
        : {
            variant: issued > 0 ? 'warning' : 'error',
            title:
              issued > 0
                ? t('{issued} of {count} documents issued', {
                    issued,
                    count: generateDocumentsInfo.length,
                  })
                : t('No document was issued'),
            description: failures.join('\n'),
            descriptionClassName: 'whitespace-pre-line',
            duration: 100_000,
            closeButton: true,
          };
    },
    // Issuing creates real documents and emails them to clients, so an accidental repeat of the
    // same batch cannot be undone.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });

  return {
    fetching,
    issueDocuments: async variables => {
      await execute(variables);
      // Also when it failed: some may have been issued before the connection was lost.
      notifyDocumentIssued();
    },
  };
};
