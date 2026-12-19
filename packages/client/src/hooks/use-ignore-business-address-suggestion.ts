import {
  IgnoreBusinessAddressSuggestionDocument,
  type IgnoreBusinessAddressSuggestionMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation IgnoreBusinessAddressSuggestion(
    $businessId: UUID!
    $address: BusinessAddressDetailsInput!
  ) {
    ignoreBusinessAddressSuggestion(businessId: $businessId, address: $address)
  }
`;

type UseIgnoreBusinessAddressSuggestion = {
  fetching: boolean;
  /** Resolves to whether the address is now ignored */
  ignoreBusinessAddressSuggestion: (
    variables: IgnoreBusinessAddressSuggestionMutationVariables,
  ) => Promise<boolean | void>;
};

/** Stops the manual automations from offering a bank address for a business again. */
export const useIgnoreBusinessAddressSuggestion = (): UseIgnoreBusinessAddressSuggestion => {
  const { fetching, execute } = useApiMutation({
    document: IgnoreBusinessAddressSuggestionDocument,
    notificationId: variables => `ignoreBusinessAddressSuggestion-${variables.businessId}`,
    loadingMessage: t('Ignoring the bank address'),
    errorMessage: t('Could not ignore the bank address'),
    select: data => data.ignoreBusinessAddressSuggestion,
    successToast: { description: t('This bank address will not be offered again') },
  });

  return { fetching, ignoreBusinessAddressSuggestion: execute };
};
