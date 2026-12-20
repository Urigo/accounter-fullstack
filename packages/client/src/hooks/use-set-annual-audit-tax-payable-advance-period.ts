import {
  SetAnnualAuditTaxPayableAdvancePeriodDocument,
  type SetAnnualAuditTaxPayableAdvancePeriodMutation,
  type SetAnnualAuditTaxPayableAdvancePeriodMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetAnnualAuditTaxPayableAdvancePeriod(
    $input: SetAnnualAuditTaxPayableAdvancePeriodInput!
  ) {
    setAnnualAuditTaxPayableAdvancePeriod(input: $input) {
      id
      stepId
      evidence
    }
  }
`;

type UseSetAnnualAuditTaxPayableAdvancePeriod = {
  fetching: boolean;
  setAdvancePeriod: (
    variables: SetAnnualAuditTaxPayableAdvancePeriodMutationVariables,
  ) => Promise<
    SetAnnualAuditTaxPayableAdvancePeriodMutation['setAnnualAuditTaxPayableAdvancePeriod'] | void
  >;
};

export const useSetAnnualAuditTaxPayableAdvancePeriod =
  (): UseSetAnnualAuditTaxPayableAdvancePeriod => {
    const { fetching, execute } = useApiMutation({
      document: SetAnnualAuditTaxPayableAdvancePeriodDocument,
      notificationId: ({ input }) => `setAnnualAuditTaxPayableAdvancePeriod-${input.chargeId}`,
      loadingMessage: 'Saving the advance month...',
      errorMessage: 'Error saving the advance month',
      select: data => data.setAnnualAuditTaxPayableAdvancePeriod,
      successToast: (_result, { input }) => ({
        title: input.period ? `Advance set to ${input.period}` : 'Advance month removed',
      }),
    });

    return { fetching, setAdvancePeriod: execute };
  };
