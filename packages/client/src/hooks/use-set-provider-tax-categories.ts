import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetProviderTaxCategoriesMutation } from '../relay/__generated__/UseSetProviderTaxCategoriesMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetProviderTaxCategoriesMutation> = graphql`
  mutation UseSetProviderTaxCategoriesMutation(
    $provider: ProviderKey!
    $taxCategories: ProviderTaxCategoriesInput!
  ) {
    setProviderTaxCategories(provider: $provider, taxCategories: $taxCategories) {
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

type SetProviderTaxCategoriesResult =
  UseSetProviderTaxCategoriesMutation['response']['setProviderTaxCategories'];

type UseSetProviderTaxCategories = {
  fetching: boolean;
  setProviderTaxCategories: (
    variables: UseSetProviderTaxCategoriesMutation['variables'],
  ) => Promise<SetProviderTaxCategoriesResult | void>;
};

const NOTIFICATION_ID = 'set-provider-tax-categories';

// an update, safe to repeat: no dedupe
export const useSetProviderTaxCategories = (): UseSetProviderTaxCategories => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Saving bookkeeping accounts'),
    errorMessage: t('Failed to save bookkeeping accounts'),
    commonErrorPath: 'setProviderTaxCategories',
    select: data => data.setProviderTaxCategories,
    successToast: { title: t('Bookkeeping accounts saved') },
  });

  return { fetching, setProviderTaxCategories: execute };
};
