import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateChargeMutation } from '../relay/__generated__/UseUpdateChargeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateChargeMutation> = graphql`
  mutation UseUpdateChargeMutation($chargeId: UUID!, $fields: UpdateChargeInput!) {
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

type Charge = Extract<
  UseUpdateChargeMutation['response']['updateCharge'],
  { __typename: 'UpdateChargeSuccessfulResult' }
>['charge'];

type UseUpdateCharge = {
  fetching: boolean;
  updateCharge: (variables: UseUpdateChargeMutation['variables']) => Promise<Charge | void>;
};

const NOTIFICATION_ID = 'updateCharge';

export const useUpdateCharge = (): UseUpdateCharge => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Updating charge'),
    errorMessage: variables =>
      t('Error updating charge ID [{chargeId}]', { chargeId: variables.chargeId }),
    commonErrorPath: 'updateCharge',
    select: data => data.updateCharge.charge,
    successToast: { description: t('Charge updated') },
  });

  return {
    fetching,
    updateCharge: execute,
  };
};
