import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateTaxIncentiveRegimeMutation } from '../relay/__generated__/UseUpdateTaxIncentiveRegimeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateTaxIncentiveRegimeMutation> = graphql`
  mutation UseUpdateTaxIncentiveRegimeMutation(
    $ownerId: UUID
    $id: UUID!
    $input: TaxIncentiveRegimeInput!
  ) {
    updateTaxIncentiveRegime(ownerId: $ownerId, id: $id, input: $input) {
      id
    }
  }
`;

type UseUpdateTaxIncentiveRegime = {
  fetching: boolean;
  updateTaxIncentiveRegime: (
    variables: UseUpdateTaxIncentiveRegimeMutation['variables'],
  ) => Promise<UseUpdateTaxIncentiveRegimeMutation['response']['updateTaxIncentiveRegime'] | void>;
};

export const useUpdateTaxIncentiveRegime = (): UseUpdateTaxIncentiveRegime => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'updateTaxIncentiveRegime',
    loadingMessage: t('Saving tax incentive regime'),
    errorMessage: t('Error saving the tax incentive regime'),
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error saving the tax incentive regime'),
    select: data => data.updateTaxIncentiveRegime,
    successToast: { description: t('Tax incentive regime was saved') },
  });

  return { fetching, updateTaxIncentiveRegime: execute };
};
