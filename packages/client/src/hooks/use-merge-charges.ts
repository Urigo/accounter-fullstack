import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseMergeChargesMutation } from '../relay/__generated__/UseMergeChargesMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseMergeChargesMutation> = graphql`
  mutation UseMergeChargesMutation(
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

type Charge = Extract<
  UseMergeChargesMutation['response']['mergeCharges'],
  { __typename: 'MergeChargeSuccessfulResult' }
>['charge'];

type UseMergeCharges = {
  fetching: boolean;
  mergeCharges: (variables: UseMergeChargesMutation['variables']) => Promise<Charge | void>;
};

const NOTIFICATION_ID = 'mergeCharges';

export const useMergeCharges = (): UseMergeCharges => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.baseChargeID}`,
    loadingMessage: t('Merging Charges'),
    errorMessage: variables =>
      t('Error merging into charge ID [{baseChargeID}]', { baseChargeID: variables.baseChargeID }),
    commonErrorPath: 'mergeCharges',
    select: data => data.mergeCharges.charge,
    successToast: { description: t('Charges were merged') },
  });

  return {
    fetching,
    mergeCharges: execute,
  };
};
