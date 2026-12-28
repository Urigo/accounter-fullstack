import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetAnnualAuditOpeningBalanceExplanationMutation } from '../relay/__generated__/UseSetAnnualAuditOpeningBalanceExplanationMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetAnnualAuditOpeningBalanceExplanationMutation> = graphql`
  mutation UseSetAnnualAuditOpeningBalanceExplanationMutation(
    $input: SetAnnualAuditOpeningBalanceExplanationInput!
  ) {
    setAnnualAuditOpeningBalanceExplanation(input: $input) {
      id
      unexplainedCount
    }
  }
`;

type UseSetAnnualAuditOpeningBalanceExplanation = {
  fetching: boolean;
  setExplanation: (
    variables: UseSetAnnualAuditOpeningBalanceExplanationMutation['variables'],
  ) => Promise<
    | UseSetAnnualAuditOpeningBalanceExplanationMutation['response']['setAnnualAuditOpeningBalanceExplanation']
    | void
  >;
};

const NOTIFICATION_ID = 'setAnnualAuditOpeningBalanceExplanation';

export const useSetAnnualAuditOpeningBalanceExplanation =
  (): UseSetAnnualAuditOpeningBalanceExplanation => {
    const { fetching, execute } = useApiMutation({
      mutation,
      notificationId: ({ input }) =>
        `${NOTIFICATION_ID}-${input.ownerId}-${input.year}-${input.entityId}`,
      loadingMessage: t('Saving explanation...'),
      errorMessage: t('Error saving the explanation'),
      select: data => data.setAnnualAuditOpeningBalanceExplanation,
      successToast: (_result, { input }) => ({
        title: input.explanation?.trim() ? t('Explanation saved') : t('Explanation removed'),
      }),
      // This flow keeps sonner's default toast lifetime rather than the app-wide long-lived one.
      errorToast: { duration: undefined, closeButton: undefined },
    });

    return { fetching, setExplanation: execute };
  };
