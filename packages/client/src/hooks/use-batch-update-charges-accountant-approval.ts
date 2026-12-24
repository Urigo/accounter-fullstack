import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseBatchUpdateChargesAccountantApprovalMutation } from '../relay/__generated__/UseBatchUpdateChargesAccountantApprovalMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseBatchUpdateChargesAccountantApprovalMutation> = graphql`
  mutation UseBatchUpdateChargesAccountantApprovalMutation(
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

type Charges = Extract<
  UseBatchUpdateChargesAccountantApprovalMutation['response']['batchUpdateChargesAccountantApproval'],
  { __typename: 'BatchUpdateChargesSuccessfulResult' }
>['charges'];

type UseBatchUpdateChargesAccountantApproval = {
  fetching: boolean;
  batchUpdateChargesAccountantApproval: (
    variables: UseBatchUpdateChargesAccountantApprovalMutation['variables'],
  ) => Promise<Charges | void>;
};

const NOTIFICATION_ID = 'batchUpdateChargesAccountantApproval';

export const useBatchUpdateChargesAccountantApproval =
  (): UseBatchUpdateChargesAccountantApproval => {
    const { fetching, execute } = useApiMutation({
      mutation,
      // Short, stable toast id — a batch action, so don't build it from every selected UUID.
      notificationId: `${NOTIFICATION_ID}-batch`,
      loadingMessage: t('Updating accountant status'),
      errorMessage: t('Error updating charges accountant status'),
      commonErrorPath: 'batchUpdateChargesAccountantApproval',
      select: data => data.batchUpdateChargesAccountantApproval.charges,
      successToast: (_result, variables) => {
        const count = variables.chargeIds.length;
        return {
          description:
            count > 1
              ? t('Accountant status updated for {count} charges', { count })
              : t('Accountant status updated for {count} charge', { count }),
        };
      },
    });

    return {
      fetching,
      batchUpdateChargesAccountantApproval: execute,
    };
  };
