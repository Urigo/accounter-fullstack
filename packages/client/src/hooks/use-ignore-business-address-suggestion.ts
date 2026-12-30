import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseIgnoreBusinessAddressSuggestionMutation } from '../relay/__generated__/UseIgnoreBusinessAddressSuggestionMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseIgnoreBusinessAddressSuggestionMutation> = graphql`
  mutation UseIgnoreBusinessAddressSuggestionMutation(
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
    variables: UseIgnoreBusinessAddressSuggestionMutation['variables'],
  ) => Promise<boolean | void>;
};

/** Stops the manual automations from offering a bank address for a business again. */
export const useIgnoreBusinessAddressSuggestion = (): UseIgnoreBusinessAddressSuggestion => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `ignoreBusinessAddressSuggestion-${variables.businessId}`,
    loadingMessage: t('Ignoring the bank address'),
    errorMessage: t('Could not ignore the bank address'),
    select: data => data.ignoreBusinessAddressSuggestion,
    successToast: { description: t('This bank address will not be offered again') },
  });

  return { fetching, ignoreBusinessAddressSuggestion: execute };
};
