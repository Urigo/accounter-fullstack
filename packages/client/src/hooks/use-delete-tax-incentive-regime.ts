import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteTaxIncentiveRegimeMutation } from '../relay/__generated__/UseDeleteTaxIncentiveRegimeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteTaxIncentiveRegimeMutation> = graphql`
  mutation UseDeleteTaxIncentiveRegimeMutation($ownerId: UUID, $id: UUID!) {
    deleteTaxIncentiveRegime(ownerId: $ownerId, id: $id)
  }
`;

type UseDeleteTaxIncentiveRegime = {
  fetching: boolean;
  deleteTaxIncentiveRegime: (
    variables: UseDeleteTaxIncentiveRegimeMutation['variables'],
  ) => Promise<UseDeleteTaxIncentiveRegimeMutation['response']['deleteTaxIncentiveRegime'] | void>;
};

export const useDeleteTaxIncentiveRegime = (): UseDeleteTaxIncentiveRegime => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'deleteTaxIncentiveRegime',
    loadingMessage: t('Deleting tax incentive regime'),
    errorMessage: t('Error deleting the tax incentive regime'),
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error deleting the tax incentive regime'),
    select: data => data.deleteTaxIncentiveRegime,
    successToast: { description: t('Tax incentive regime was deleted') },
  });

  return { fetching, deleteTaxIncentiveRegime: execute };
};
