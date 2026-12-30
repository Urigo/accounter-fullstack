import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteProviderCredentialsMutation } from '../relay/__generated__/UseDeleteProviderCredentialsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteProviderCredentialsMutation> = graphql`
  mutation UseDeleteProviderCredentialsMutation($provider: ProviderKey!) {
    deleteProviderCredentials(provider: $provider) {
      ... on ProviderCredentialDeleteResult {
        id
        provider
        success
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type DeleteProviderCredentialsResult =
  UseDeleteProviderCredentialsMutation['response']['deleteProviderCredentials'];

type UseDeleteProviderCredentials = {
  fetching: boolean;
  deleteCredentials: (
    variables: UseDeleteProviderCredentialsMutation['variables'],
  ) => Promise<DeleteProviderCredentialsResult | void>;
};

const NOTIFICATION_ID = 'delete-provider-credentials';

export const useDeleteProviderCredentials = (): UseDeleteProviderCredentials => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Disconnecting provider'),
    errorMessage: t('Failed to disconnect provider'),
    commonErrorPath: 'deleteProviderCredentials',
    select: data => data.deleteProviderCredentials,
    successToast: { title: t('Provider disconnected') },
  });

  return { fetching, deleteCredentials: execute };
};
