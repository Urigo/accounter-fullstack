import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetDeelCredentialsMutation } from '../relay/__generated__/UseSetDeelCredentialsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetDeelCredentialsMutation> = graphql`
  mutation UseSetDeelCredentialsMutation($apiToken: String!, $businessId: UUID) {
    setDeelCredentials(apiToken: $apiToken, businessId: $businessId) {
      ... on ProviderCredentialResult {
        id
        provider
        configuredAt
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type SetDeelCredentialsResult = UseSetDeelCredentialsMutation['response']['setDeelCredentials'];

type UseSetDeelCredentials = {
  fetching: boolean;
  setCredentials: (
    variables: UseSetDeelCredentialsMutation['variables'],
  ) => Promise<SetDeelCredentialsResult | void>;
};

const NOTIFICATION_ID = 'set-deel-credentials';

export const useSetDeelCredentials = (): UseSetDeelCredentials => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Saving Deel credentials'),
    errorMessage: t('Failed to save Deel credentials'),
    commonErrorPath: 'setDeelCredentials',
    select: data => data.setDeelCredentials,
    successToast: { title: t('Deel connected') },
  });

  return { fetching, setCredentials: execute };
};
