import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseFinalizeTaxAdjustmentDocumentMutation } from '../relay/__generated__/UseFinalizeTaxAdjustmentDocumentMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseFinalizeTaxAdjustmentDocumentMutation> = graphql`
  mutation UseFinalizeTaxAdjustmentDocumentMutation($year: Int!, $reason: String) {
    finalizeTaxAdjustmentDocument(year: $year, reason: $reason) {
      id
      year
      status
      finalizedAt
      finalizeReason
    }
  }
`;

type UseFinalizeTaxAdjustmentDocument = {
  fetching: boolean;
  /** Resolves to the final copy's facts, or to nothing when the year was not finalized */
  finalizeTaxAdjustmentDocument: (
    variables: UseFinalizeTaxAdjustmentDocumentMutation['variables'],
  ) => Promise<
    UseFinalizeTaxAdjustmentDocumentMutation['response']['finalizeTaxAdjustmentDocument'] | void
  >;
};

/**
 * Finalizes a year's tax adjustment document: the server stores the document as computed at that
 * moment as the year's final copy. With a failing check it needs a reason. Not deduped:
 * finalizing again on purpose, after the books changed, sends the same variables.
 */
export const useFinalizeTaxAdjustmentDocument = (): UseFinalizeTaxAdjustmentDocument => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `finalizeTaxAdjustmentDocument-${variables.year}`,
    loadingMessage: t('Finalizing the tax adjustment document'),
    errorMessage: t('Error finalizing the tax adjustment document'),
    select: data => data.finalizeTaxAdjustmentDocument,
    successToast: (_, variables) => ({
      description: t('The tax adjustment document of {year} was finalized', {
        year: variables.year,
      }),
    }),
  });

  return { fetching, finalizeTaxAdjustmentDocument: execute };
};
