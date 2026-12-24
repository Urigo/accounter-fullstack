import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseIssueMonthlyDocumentsMutation } from '../relay/__generated__/UseIssueMonthlyDocumentsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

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
  // TODO: add authentication
  // TODO: add local data update method after change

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
      return void 0;
    },
    successToast: { description: t('Documents issued successfully') },
    // Issuing creates real documents and emails them to clients, so an accidental repeat of the
    // same batch cannot be undone.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });

  return {
    fetching,
    issueDocuments: execute,
  };
};
