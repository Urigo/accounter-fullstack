import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreateDepositFromChargeMutation } from '../relay/__generated__/UseCreateDepositFromChargeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreateDepositFromChargeMutation> = graphql`
  mutation UseCreateDepositFromChargeMutation($chargeId: UUID!, $name: String!) {
    createDepositFromCharge(chargeId: $chargeId, name: $name) {
      id
      name
      currency
      isOpen
    }
  }
`;

type CreateDepositFromChargeVars = { chargeId: string; name: string };

type UseCreateDepositFromCharge = {
  creating: boolean;
  createDepositFromCharge: (variables: CreateDepositFromChargeVars) => Promise<string | null>;
};

const NOTIFICATION_ID = 'createDepositFromCharge';

export const useCreateDepositFromCharge = (): UseCreateDepositFromCharge => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Creating deposit'),
    errorMessage: variables =>
      t('Error creating deposit "{name}" from charge', { name: variables.name }),
    select: data => data.createDepositFromCharge,
    successToast: deposit => ({
      title: t('Deposit created'),
      description: t('Deposit "{name}" ({currency}) created successfully', {
        name: deposit.name,
        currency: String(deposit.currency),
      }),
    }),
  });

  const createDepositFromCharge = useCallback(
    async (variables: CreateDepositFromChargeVars) => (await execute(variables))?.id ?? null,
    [execute],
  );

  return {
    creating: fetching,
    createDepositFromCharge,
  };
};
