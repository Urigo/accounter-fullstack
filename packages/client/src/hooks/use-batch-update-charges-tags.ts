import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseBatchUpdateChargesTagsMutation } from '../relay/__generated__/UseBatchUpdateChargesTagsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseBatchUpdateChargesTagsMutation> = graphql`
  mutation UseBatchUpdateChargesTagsMutation(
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
          ...ChargeRows_charges
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type Charges = Extract<
  UseBatchUpdateChargesTagsMutation['response']['batchUpdateChargesTags'],
  { __typename: 'BatchUpdateChargesTagsSuccessfulResult' }
>['charges'];

type UseBatchUpdateChargesTags = {
  fetching: boolean;
  batchUpdateChargesTags: (
    variables: UseBatchUpdateChargesTagsMutation['variables'],
  ) => Promise<Charges | void>;
};

const NOTIFICATION_ID = 'batchUpdateChargesTags';

export const useBatchUpdateChargesTags = (): UseBatchUpdateChargesTags => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
