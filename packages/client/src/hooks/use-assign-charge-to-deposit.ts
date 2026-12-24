import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseAssignChargeToDepositMutation } from '../relay/__generated__/UseAssignChargeToDepositMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAssignChargeToDepositMutation> = graphql`
  mutation UseAssignChargeToDepositMutation($chargeId: UUID!, $depositId: String!) {
    assignChargeToDeposit(chargeId: $chargeId, depositId: $depositId) {
      id
    }
  }
`;

type AssignVars = { chargeId: string; depositId: string };

type UseAssignChargeToDeposit = {
  assigning: boolean;
  /** Resolves to the id of the deposit the charge was assigned to, or to nothing on failure. */
  assignChargeToDeposit: (variables: AssignVars) => Promise<string | void>;
};

const NOTIFICATION_ID = 'assignChargeToDeposit';

export const useAssignChargeToDeposit = (): UseAssignChargeToDeposit => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Assigning to deposit'),
    errorMessage: variables =>
      t('Error assigning charge {chargeId} to deposit {depositId}', {
        chargeId: variables.chargeId,
        depositId: variables.depositId,
      }),
    select: data => data.assignChargeToDeposit.id,
    successToast: depositId => ({
      description: t('Charge assigned to deposit {depositId}', { depositId }),
    }),
  });

  return {
    assigning: fetching,
    assignChargeToDeposit: execute,
  };
};
