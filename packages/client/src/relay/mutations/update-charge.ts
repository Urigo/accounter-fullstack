import { graphql } from 'react-relay';
import type { UpdateChargeMutation } from '../__generated__/UpdateChargeMutation.graphql.js';
import type { useUpdateCharge } from '../../hooks/use-update-charge.js';
import { t } from '../../i18n/index.js';
import { useRelayApiMutation } from './use-relay-api-mutation.js';

/** The charge comes back with the fields of its row, so the store updates the row by itself. */
const mutation = graphql`
  mutation UpdateChargeMutation($chargeId: UUID!, $fields: UpdateChargeInput!) {
    updateCharge(chargeId: $chargeId, fields: $fields) {
      __typename
      ... on UpdateChargeSuccessfulResult {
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

type UseUpdateCharge = ReturnType<typeof useUpdateCharge>;

/** `useUpdateCharge` through Relay. */
export const useUpdateChargeRelay: typeof useUpdateCharge = () => {
  const { fetching, execute } = useRelayApiMutation<UpdateChargeMutation, 'updateCharge', unknown>({
    mutation,
    notificationId: variables => `updateCharge-${variables.chargeId}`,
    loadingMessage: t('Updating charge'),
    errorMessage: variables => t('Error updating charge ID [{id}]', { id: variables.chargeId }),
    commonErrorPath: 'updateCharge',
    select: data => {
      const result = data.updateCharge;
      if (result.__typename !== 'UpdateChargeSuccessfulResult') {
        throw new Error('Unexpected result');
      }
      return result.charge;
    },
    successToast: { description: t('Charge updated') },
  });
  // The charge handed back is Relay's, already in the store: a caller passes it on only as a sign
  // of success (see `charge-hooks.ts`).
  return { fetching, updateCharge: execute as unknown as UseUpdateCharge['updateCharge'] };
};
