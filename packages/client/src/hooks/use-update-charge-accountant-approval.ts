import { graphql } from 'react-relay';
import { type AccountantStatus } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import type { UseUpdateChargeAccountantApprovalMutation } from '../relay/__generated__/UseUpdateChargeAccountantApprovalMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateChargeAccountantApprovalMutation> = graphql`
  mutation UseUpdateChargeAccountantApprovalMutation($chargeId: UUID!, $status: AccountantStatus!) {
    updateChargeAccountantApproval(chargeId: $chargeId, approvalStatus: $status)
  }
`;

type UseUpdateChargeAccountantApproval = {
  fetching: boolean;
  updateChargeAccountantApproval: (
    variables: UseUpdateChargeAccountantApprovalMutation['variables'],
  ) => Promise<AccountantStatus | void>;
};

const NOTIFICATION_ID = 'updateChargeAccountantApproval';

export const useUpdateChargeAccountantApproval = (): UseUpdateChargeAccountantApproval => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Updating approval status'),
    errorMessage: variables =>
      t('Error toggling accountant approval to ledger record ID [{chargeId}]', {
        chargeId: variables.chargeId,
      }),
    commonErrorPath: 'updateChargeAccountantApproval',
    select: data => data.updateChargeAccountantApproval,
    // A scalar, which the store cannot file by itself: set on the charge, every row of it shows it.
    updater: variables => (store, data) => {
      const status = data?.updateChargeAccountantApproval;
      if (status) {
        store.get(variables.chargeId)?.setValue(status, 'accountantApproval');
      }
    },
    successToast: { description: t('Accountant approval was updated') },
  });

  return {
    fetching,
    updateChargeAccountantApproval: execute,
  };
};
