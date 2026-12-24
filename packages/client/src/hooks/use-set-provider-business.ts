import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetProviderBusinessMutation } from '../relay/__generated__/UseSetProviderBusinessMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetProviderBusinessMutation> = graphql`
  mutation UseSetProviderBusinessMutation($provider: ProviderKey!, $businessId: UUID!) {
    setProviderBusiness(provider: $provider, businessId: $businessId) {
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

type SetProviderBusinessResult = UseSetProviderBusinessMutation['response']['setProviderBusiness'];

type UseSetProviderBusiness = {
  fetching: boolean;
  setProviderBusiness: (
    variables: UseSetProviderBusinessMutation['variables'],
  ) => Promise<SetProviderBusinessResult | void>;
};

const NOTIFICATION_ID = 'set-provider-business';

export const useSetProviderBusiness = (): UseSetProviderBusiness => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Saving provider business'),
    errorMessage: t('Failed to save provider business'),
    commonErrorPath: 'setProviderBusiness',
    select: data => data.setProviderBusiness,
    successToast: { title: t('Provider business saved') },
  });

  return { fetching, setProviderBusiness: execute };
};
