import { graphql } from 'react-relay';
import type { BatchUpdateChargesAccountantApprovalMutation } from '../__generated__/BatchUpdateChargesAccountantApprovalMutation.graphql.js';
import type { useBatchUpdateChargesAccountantApproval } from '../../hooks/use-batch-update-charges-accountant-approval.js';
import { t } from '../../i18n/index.js';
import { useRelayApiMutation } from './use-relay-api-mutation.js';

/** Each charge comes back with its new status, which the store files on the charge. */
const mutation = graphql`
  mutation BatchUpdateChargesAccountantApprovalMutation(
    $chargeIds: [UUID!]!
    $status: AccountantStatus!
  ) {
    batchUpdateChargesAccountantApproval(chargeIds: $chargeIds, approvalStatus: $status) {
      __typename
      ... on BatchUpdateChargesSuccessfulResult {
        charges {
          id
          accountantApproval
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type Hook = ReturnType<typeof useBatchUpdateChargesAccountantApproval>;

/** `useBatchUpdateChargesAccountantApproval` through Relay. */
export const useBatchUpdateChargesAccountantApprovalRelay: typeof useBatchUpdateChargesAccountantApproval =
  () => {
    const { fetching, execute } = useRelayApiMutation<
      BatchUpdateChargesAccountantApprovalMutation,
      'batchUpdateChargesAccountantApproval',
      unknown
    >({
      mutation,
      notificationId: 'batchUpdateChargesAccountantApproval-batch',
      loadingMessage: t('Updating accountant status'),
      errorMessage: t('Error updating charges accountant status'),
      commonErrorPath: 'batchUpdateChargesAccountantApproval',
      select: data => {
        const result = data.batchUpdateChargesAccountantApproval;
        if (result.__typename !== 'BatchUpdateChargesSuccessfulResult') {
          throw new Error('Unexpected result');
        }
        return result.charges;
      },
      successToast: (_result, variables) => {
        const count = Array.isArray(variables.chargeIds) ? variables.chargeIds.length : 1;
        return {
          description:
            count > 1
              ? t('Accountant status updated for {count} charges', { count })
              : t('Accountant status updated for 1 charge'),
        };
      },
    });
    return {
      fetching,
      batchUpdateChargesAccountantApproval:
        execute as unknown as Hook['batchUpdateChargesAccountantApproval'],
    };
  };
