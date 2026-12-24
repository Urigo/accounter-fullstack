import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import { useRefreshCharges } from '../providers/charge-refresh.js';
import type { UseBatchUpdateChargesMutation } from '../relay/__generated__/UseBatchUpdateChargesMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseBatchUpdateChargesMutation> = graphql`
  mutation UseBatchUpdateChargesMutation($chargeIds: [UUID!]!, $fields: UpdateChargeInput!) {
    batchUpdateCharges(chargeIds: $chargeIds, fields: $fields) {
      __typename
      ... on BatchUpdateChargesSuccessfulResult {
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
  UseBatchUpdateChargesMutation['response']['batchUpdateCharges'],
  { __typename: 'BatchUpdateChargesSuccessfulResult' }
>['charges'];

type UseBatchUpdateCharges = {
  fetching: boolean;
  batchUpdateCharges: (
    variables: UseBatchUpdateChargesMutation['variables'],
  ) => Promise<Charges | void>;
};

const NOTIFICATION_ID = 'batchUpdateCharges';

export const useBatchUpdateCharges = (): UseBatchUpdateCharges => {
  // TODO: add authentication

  // A batch update, by definition, changes charges the caller isn't rendering an action for — the
  // similar-charges dialog applies one charge's tags/description to a set of others. Any of those
  // that are rows in a charges table would otherwise keep their pre-mutation values until a reload,
  // so refresh them here rather than asking every caller to remember. A no-op outside a charges
  // table, and for ids that aren't currently rendered.
  const refreshCharges = useRefreshCharges();

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeIds[0]}`,
    loadingMessage: t('Updating charge'),
    errorMessage: variables =>
      t('Error updating charge IDs [{ids}]', { ids: variables.chargeIds.join(', ') }),
    commonErrorPath: 'batchUpdateCharges',
    select: data => data.batchUpdateCharges.charges,
    successToast: (_result, variables) => {
      const count = variables.chargeIds.length;
      return {
        description:
          count > 1
            ? t('{count} charges updated', { count })
            : t('{count} charge updated', { count }),
      };
    },
    // The server's own list, not the requested ids — only these actually changed.
    onSuccess: charges => refreshCharges(charges.map(charge => charge.id)),
  });

  return {
    fetching,
    batchUpdateCharges: execute,
  };
};
