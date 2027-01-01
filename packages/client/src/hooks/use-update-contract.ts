import { graphql } from 'react-relay';
import type { UpdateContractInput } from '../gql/schema-types.js';
import { t } from '../i18n/index.js';
import type { UseUpdateContractMutation } from '../relay/__generated__/UseUpdateContractMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';
import { notifyContractsChanged } from './use-on-contracts-changed.js';

type Variables = { contractId: string; input: UpdateContractInput };

const mutation: MutationNode<WithVariables<UseUpdateContractMutation, Variables>> = graphql`
  mutation UseUpdateContractMutation($contractId: UUID!, $input: UpdateContractInput!) {
    # Every field a list of contracts shows, so each updates by itself.
    updateContract(contractId: $contractId, input: $input) {
      id
      isActive
      purchaseOrders
      startDate
      endDate
      amount {
        raw
        currency
      }
      annualValue {
        raw
        currency
      }
      billingCycle
      documentType
      product
      plan
      operationsLimit
      msCloud
      remarks
      issueBlocker
    }
  }
`;

type Contract = UseUpdateContractMutation['response']['updateContract'];

type UseUpdateContract = {
  updating: boolean;
  updateContract: (variables: Variables) => Promise<Contract | void>;
};

const NOTIFICATION_ID = 'updateContract';

export const useUpdateContract = (): UseUpdateContract => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.contractId}`,
    loadingMessage: t('Updating contract'),
    errorMessage: variables =>
      t('Error updating contract ID [{contractId}]', { contractId: variables.contractId }),
    commonErrorPath: 'updateContract',
    select: data => data.updateContract,
    successToast: { description: t('Contract updated') },
    onSuccess: notifyContractsChanged,
  });

  return {
    updating: fetching,
    updateContract: execute,
  };
};
