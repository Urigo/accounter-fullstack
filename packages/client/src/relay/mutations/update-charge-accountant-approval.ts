import { graphql } from 'react-relay';
import type { UpdateChargeAccountantApprovalMutation } from '../__generated__/UpdateChargeAccountantApprovalMutation.graphql.js';
import type { useUpdateChargeAccountantApproval } from '../../hooks/use-update-charge-accountant-approval.js';
import { useRelayApiMutation } from './use-relay-api-mutation.js';

const mutation = graphql`
  mutation UpdateChargeAccountantApprovalMutation($chargeId: UUID!, $status: AccountantStatus!) {
    updateChargeAccountantApproval(chargeId: $chargeId, approvalStatus: $status)
  }
`;

type Hook = ReturnType<typeof useUpdateChargeAccountantApproval>;

/**
 * `useUpdateChargeAccountantApproval` through Relay. The mutation hands back the status alone, a
 * scalar the store cannot file by itself: it is set on the charge, and every row of the charge
 * shows it.
 */
export const useUpdateChargeAccountantApprovalRelay: typeof useUpdateChargeAccountantApproval =
  () => {
    const { fetching, execute } = useRelayApiMutation<
      UpdateChargeAccountantApprovalMutation,
      undefined,
      UpdateChargeAccountantApprovalMutation['response']['updateChargeAccountantApproval']
    >({
      mutation,
      notificationId: variables => `updateChargeAccountantApproval-${variables.chargeId}`,
      loadingMessage: 'Updating approval status',
      errorMessage: variables =>
        `Error toggling accountant approval to ledger record ID [${variables.chargeId}]`,
      select: data => data.updateChargeAccountantApproval,
      successToast: { description: 'Accountant approval was updated' },
      updater: variables => (store, data) => {
        const status = data?.updateChargeAccountantApproval;
        if (status) {
          store.get(variables.chargeId)?.setValue(status, 'accountantApproval');
        }
      },
    });
    return {
      fetching,
      updateChargeAccountantApproval: execute as unknown as Hook['updateChargeAccountantApproval'],
    };
  };
