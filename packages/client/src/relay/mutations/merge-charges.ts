import { graphql } from 'react-relay';
import type { MergeChargesMutation } from '../__generated__/MergeChargesMutation.graphql.js';
import type { useMergeCharges } from '../../hooks/use-merge-charges.js';
import { useRelayApiMutation } from './use-relay-api-mutation.js';

/**
 * The charge merged into comes back with the fields of its row. The charges merged away are gone
 * on the server: the screen reads its lists again after a merge.
 */
const mutation = graphql`
  mutation MergeChargesMutation(
    $baseChargeID: UUID!
    $chargeIdsToMerge: [UUID!]!
    $fields: UpdateChargeInput
  ) {
    mergeCharges(
      baseChargeID: $baseChargeID
      chargeIdsToMerge: $chargeIdsToMerge
      fields: $fields
    ) {
      __typename
      ... on MergeChargeSuccessfulResult {
        charge {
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

type Hook = ReturnType<typeof useMergeCharges>;

/** `useMergeCharges` through Relay. */
export const useMergeChargesRelay: typeof useMergeCharges = () => {
  const { fetching, execute } = useRelayApiMutation<MergeChargesMutation, 'mergeCharges', unknown>({
    mutation,
    notificationId: variables => `mergeCharges-${variables.baseChargeID}`,
    loadingMessage: 'Merging Charges',
    errorMessage: variables => `Error merging into charge ID [${variables.baseChargeID}]`,
    commonErrorPath: 'mergeCharges',
    select: data => {
      const result = data.mergeCharges;
      if (result.__typename !== 'MergeChargeSuccessfulResult') {
        throw new Error('Unexpected result');
      }
      return result.charge;
    },
    successToast: { description: 'Charges were merged' },
  });
  return { fetching, mergeCharges: execute as unknown as Hook['mergeCharges'] };
};
