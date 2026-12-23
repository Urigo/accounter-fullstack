import {
  BatchUpdateChargesAccountantApprovalDocument,
  type BatchUpdateChargesAccountantApprovalMutation,
  type BatchUpdateChargesAccountantApprovalMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation BatchUpdateChargesAccountantApproval($chargeIds: [UUID!]!, $status: AccountantStatus!) {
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
  BatchUpdateChargesAccountantApprovalMutation['batchUpdateChargesAccountantApproval'],
  { __typename: 'BatchUpdateChargesSuccessfulResult' }
>['charges'];

type UseBatchUpdateChargesAccountantApproval = {
  fetching: boolean;
  batchUpdateChargesAccountantApproval: (
    variables: BatchUpdateChargesAccountantApprovalMutationVariables,
  ) => Promise<Charges | void>;
};

const NOTIFICATION_ID = 'batchUpdateChargesAccountantApproval';

const toChargeIds = (
  chargeIds: BatchUpdateChargesAccountantApprovalMutationVariables['chargeIds'],
): string[] => (Array.isArray(chargeIds) ? chargeIds : [chargeIds]);

export const useBatchUpdateChargesAccountantApproval =
  (): UseBatchUpdateChargesAccountantApproval => {
    const { fetching, execute } = useApiMutation({
      document: BatchUpdateChargesAccountantApprovalDocument,
      // Short, stable toast id — a batch action, so don't build it from every selected UUID.
      notificationId: `${NOTIFICATION_ID}-batch`,
      loadingMessage: t('Updating accountant status'),
      errorMessage: t('Error updating charges accountant status'),
      commonErrorPath: 'batchUpdateChargesAccountantApproval',
      select: data => data.batchUpdateChargesAccountantApproval.charges,
      successToast: (_result, variables) => {
        const count = toChargeIds(variables.chargeIds).length;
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
