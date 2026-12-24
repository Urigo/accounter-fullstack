import { graphql } from 'react-relay';
import type { UseAssignYearEndFinancialChargeMutation } from '../relay/__generated__/UseAssignYearEndFinancialChargeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAssignYearEndFinancialChargeMutation> = graphql`
  mutation UseAssignYearEndFinancialChargeMutation(
    $chargeId: UUID!
    $kind: YearEndFinancialChargeKind!
    $date: TimelessDate!
  ) {
    assignYearEndFinancialCharge(chargeId: $chargeId, kind: $kind, date: $date) {
      id
    }
  }
`;

type UseAssignYearEndFinancialCharge = {
  fetching: boolean;
  /** Resolves the assigned charge, or nothing when the server refused it (the toast says why) */
  assignYearEndFinancialCharge: (
    variables: UseAssignYearEndFinancialChargeMutation['variables'],
  ) => Promise<
    UseAssignYearEndFinancialChargeMutation['response']['assignYearEndFinancialCharge'] | void
  >;
};

/**
 * Registers an existing charge as the year-end financial charge of a slot that has none. No dedupe
 * guard: the server refuses a second assignment of the slot, and a repeat changes nothing.
 */
export const useAssignYearEndFinancialCharge = (): UseAssignYearEndFinancialCharge => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `assignYearEndFinancialCharge-${variables.kind}`,
    loadingMessage: 'Assigning the charge to its slot',
    errorMessage: 'Error assigning the year-end charge',
    select: data => data.assignYearEndFinancialCharge,
    successToast: { description: 'The charge now fills its slot' },
  });

  return {
    fetching,
    assignYearEndFinancialCharge: execute,
  };
};
