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
      unconfirmedCount
    }
  }
`;

/** What the server says came of a batch. */
export type IssueOutcome = {
  /** Why some were not issued, a message for each. */
  failures: readonly string[];
  /** How many of those may have been issued all the same. */
  unconfirmedCount: number;
};

/**
 * What came of sending this many documents, in a few words; null is that no answer came. It never
 * says that none was issued while that isn't certain: somebody would issue it in another way, and
 * the client would get two.
 */
export function outcomeTitle(count: number, outcome: IssueOutcome | null): string {
  if (!outcome || outcome.unconfirmedCount > 0) {
    return count === 1
      ? t("It isn't known yet whether the document was issued")
      : t("It isn't known yet which documents were issued");
  }
  const issued = count - outcome.failures.length;
  return issued > 0
    ? t('{issued} of {count} documents issued', { issued, count })
    : t('No document was issued');
}

type UseIssueMonthlyDocuments = {
  fetching: boolean;
  /** Resolves to null when no answer came: then it isn't known what was issued. */
  issueDocuments: (
    variables: UseIssueMonthlyDocumentsMutation['variables'],
  ) => Promise<IssueOutcome | null>;
};

const NOTIFICATION_ID = 'issue-monthly-documents';

/**
 * Issues documents and emails each to its client, which cannot be taken back. Only for
 * `IssueReviewDialog`, which has a person look at them first.
 */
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
      return { failures: result.errors ?? [], unconfirmedCount: result.unconfirmedCount };
    },
    // The server answers `success` even when some of the documents, or all of them, failed. Which,
    // and why, the dialog that sent them says.
    successToast: (outcome, { generateDocumentsInfo: { length: count } }) => {
      if (outcome.failures.length === 0) {
        return { description: t('Documents issued successfully') };
      }
      const areAllRefused = outcome.failures.length === count && outcome.unconfirmedCount === 0;
      return { variant: areAllRefused ? 'error' : 'warning', title: outcomeTitle(count, outcome) };
    },
    // The server issues nothing twice. This spares it the repeat.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });

  return {
    fetching,
    issueDocuments: async variables => {
      const outcome = await execute(variables);
      // Also when it failed: some may have been issued before the connection was lost.
      notifyDocumentIssued();
      return outcome ?? null;
    },
  };
};
