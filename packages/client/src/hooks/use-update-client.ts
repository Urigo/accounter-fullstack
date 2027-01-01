import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateClientMutation } from '../relay/__generated__/UseUpdateClientMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';
import { notifyContractsChanged } from './use-on-contracts-changed.js';

const mutation: MutationNode<UseUpdateClientMutation> = graphql`
  mutation UseUpdateClientMutation($businessId: UUID!, $fields: ClientUpdateInput!) {
    updateClient(businessId: $businessId, fields: $fields) {
      __typename
      ... on Client {
        id
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type Client = Extract<
  UseUpdateClientMutation['response']['updateClient'],
  { __typename: 'Client' }
>;

type UseUpdateClient = {
  fetching: boolean;
  updateClient: (variables: UseUpdateClientMutation['variables']) => Promise<Client | void>;
};

const NOTIFICATION_ID = 'updateClient';

export const useUpdateClient = (): UseUpdateClient => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}`,
    loadingMessage: t('Updating client'),
    errorMessage: variables =>
      t('Error updating client ID [{businessId}]', { businessId: variables.businessId }),
    commonErrorPath: 'updateClient',
    select: data => data.updateClient,
    successToast: { description: t('Client updated') },
    // Without a Green Invoice id, none of the client's contracts can be billed.
    onSuccess: notifyContractsChanged,
  });

  return {
    fetching,
    updateClient: execute,
  };
};
