import { graphql } from 'react-relay';
import type { BatchUpdateChargesTagsMutation } from '../__generated__/BatchUpdateChargesTagsMutation.graphql.js';
import type { useBatchUpdateChargesTags } from '../../hooks/use-batch-update-charges-tags.js';
import { t } from '../../i18n/index.js';
import { useRelayApiMutation } from './use-relay-api-mutation.js';

/** Each charge comes back with the fields of its row. */
const mutation = graphql`
  mutation BatchUpdateChargesTagsMutation(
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

type Hook = ReturnType<typeof useBatchUpdateChargesTags>;

/** `useBatchUpdateChargesTags` through Relay. */
export const useBatchUpdateChargesTagsRelay: typeof useBatchUpdateChargesTags = () => {
  const { fetching, execute } = useRelayApiMutation<
    BatchUpdateChargesTagsMutation,
    'batchUpdateChargesTags',
    unknown
  >({
    mutation,
    notificationId: 'batchUpdateChargesTags-batch',
    loadingMessage: t('Updating tags'),
    errorMessage: t('Error updating charges tags'),
    commonErrorPath: 'batchUpdateChargesTags',
    select: data => {
      const result = data.batchUpdateChargesTags;
      if (result.__typename !== 'BatchUpdateChargesTagsSuccessfulResult') {
        throw new Error('Unexpected result');
      }
      return result.charges;
    },
    successToast: (_result, variables) => {
      const count = Array.isArray(variables.chargeIds) ? variables.chargeIds.length : 1;
      return {
        description:
          count > 1
            ? t('Tags updated for {count} charges', { count })
            : t('Tags updated for 1 charge'),
      };
    },
  });
  return {
    fetching,
    batchUpdateChargesTags: execute as unknown as Hook['batchUpdateChargesTags'],
  };
};
