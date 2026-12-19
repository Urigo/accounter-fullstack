import {
  SetProviderTaxCategoriesDocument,
  type SetProviderTaxCategoriesMutation,
  type SetProviderTaxCategoriesMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetProviderTaxCategories(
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

type SetProviderTaxCategoriesResult = SetProviderTaxCategoriesMutation['setProviderTaxCategories'];

type UseSetProviderTaxCategories = {
  fetching: boolean;
  setProviderTaxCategories: (
    variables: SetProviderTaxCategoriesMutationVariables,
  ) => Promise<SetProviderTaxCategoriesResult | void>;
};

const NOTIFICATION_ID = 'set-provider-tax-categories';

// an update, safe to repeat: no dedupe
export const useSetProviderTaxCategories = (): UseSetProviderTaxCategories => {
  const { fetching, execute } = useApiMutation({
    document: SetProviderTaxCategoriesDocument,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Saving bookkeeping accounts'),
    errorMessage: t('Failed to save bookkeeping accounts'),
    commonErrorPath: 'setProviderTaxCategories',
    select: data => data.setProviderTaxCategories,
    successToast: { title: t('Bookkeeping accounts saved') },
  });

  return { fetching, setProviderTaxCategories: execute };
};
