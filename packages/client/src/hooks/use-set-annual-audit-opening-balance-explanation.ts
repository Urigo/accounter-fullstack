import {
  SetAnnualAuditOpeningBalanceExplanationDocument,
  type SetAnnualAuditOpeningBalanceExplanationMutation,
  type SetAnnualAuditOpeningBalanceExplanationMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetAnnualAuditOpeningBalanceExplanation(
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
    variables: SetAnnualAuditOpeningBalanceExplanationMutationVariables,
  ) => Promise<
    | SetAnnualAuditOpeningBalanceExplanationMutation['setAnnualAuditOpeningBalanceExplanation']
    | void
  >;
};

const NOTIFICATION_ID = 'setAnnualAuditOpeningBalanceExplanation';

export const useSetAnnualAuditOpeningBalanceExplanation =
  (): UseSetAnnualAuditOpeningBalanceExplanation => {
    const { fetching, execute } = useApiMutation({
      document: SetAnnualAuditOpeningBalanceExplanationDocument,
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
