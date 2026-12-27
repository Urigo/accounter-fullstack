import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseFinalizeFinancialStatementsMutation } from '../relay/__generated__/UseFinalizeFinancialStatementsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseFinalizeFinancialStatementsMutation> = graphql`
  mutation UseFinalizeFinancialStatementsMutation($year: Int!, $reason: String) {
    finalizeFinancialStatements(year: $year, reason: $reason) {
      id
      year
      status
      finalizedAt
      finalizeReason
    }
  }
`;

type UseFinalizeFinancialStatements = {
  fetching: boolean;
  /** Resolves to the final copy's facts, or to nothing when the year was not finalized */
  finalizeFinancialStatements: (
    variables: UseFinalizeFinancialStatementsMutation['variables'],
  ) => Promise<
    UseFinalizeFinancialStatementsMutation['response']['finalizeFinancialStatements'] | void
  >;
};

/**
 * Finalizes a year's financial statements: the server stores the document as computed at that
 * moment as the year's final copy, replacing an earlier one. With a failing check it needs a
 * reason. Not deduped: finalizing again on purpose, after the books changed, sends the same
 * variables.
 */
export const useFinalizeFinancialStatements = (): UseFinalizeFinancialStatements => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `finalizeFinancialStatements-${variables.year}`,
    loadingMessage: t('Finalizing the financial statements'),
    errorMessage: t('Error finalizing the financial statements'),
    select: data => data.finalizeFinancialStatements,
    successToast: (_, variables) => ({
      description: t('The financial statements of {year} were finalized', {
        year: variables.year,
      }),
    }),
  });

  return { fetching, finalizeFinancialStatements: execute };
};
