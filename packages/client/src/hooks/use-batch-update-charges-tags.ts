import {
  BatchUpdateChargesTagsDocument,
  type BatchUpdateChargesTagsMutation,
  type BatchUpdateChargesTagsMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation BatchUpdateChargesTags(
    $chargeIds: [UUID!]!
    $addTagIds: [UUID!]
    $removeTagIds: [UUID!]
  ) {
    batchUpdateChargesTags(
      chargeIds: $chargeIds
      addTagIds: $addTagIds
      removeTagIds: $removeTagIds
    ) {
      __typename
      ... on BatchUpdateChargesTagsSuccessfulResult {
        charges {
          id
          ...ChargeMutationResultFields
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type Charges = Extract<
  BatchUpdateChargesTagsMutation['batchUpdateChargesTags'],
  { __typename: 'BatchUpdateChargesTagsSuccessfulResult' }
>['charges'];

type UseBatchUpdateChargesTags = {
  fetching: boolean;
  batchUpdateChargesTags: (
    variables: BatchUpdateChargesTagsMutationVariables,
  ) => Promise<Charges | void>;
};

const NOTIFICATION_ID = 'batchUpdateChargesTags';

export const useBatchUpdateChargesTags = (): UseBatchUpdateChargesTags => {
  const { fetching, execute } = useApiMutation({
    document: BatchUpdateChargesTagsDocument,
    // Short, stable toast id — a batch action, so don't build it from every selected UUID.
    notificationId: `${NOTIFICATION_ID}-batch`,
    loadingMessage: t('Updating tags'),
    errorMessage: t('Error updating charges tags'),
    commonErrorPath: 'batchUpdateChargesTags',
    select: data => data.batchUpdateChargesTags.charges,
    successToast: (_result, variables) => {
      const count = variables.chargeIds.length;
      return {
        description:
          count > 1
            ? t('Tags updated for {count} charges', { count })
            : t('Tags updated for {count} charge', { count }),
      };
    },
  });

  return {
    fetching,
    batchUpdateChargesTags: execute,
  };
};
