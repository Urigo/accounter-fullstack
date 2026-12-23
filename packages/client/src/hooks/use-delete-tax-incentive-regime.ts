import {
  DeleteTaxIncentiveRegimeDocument,
  type DeleteTaxIncentiveRegimeMutation,
  type DeleteTaxIncentiveRegimeMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DeleteTaxIncentiveRegime($ownerId: UUID, $id: UUID!) {
    deleteTaxIncentiveRegime(ownerId: $ownerId, id: $id)
  }
`;

type UseDeleteTaxIncentiveRegime = {
  fetching: boolean;
  deleteTaxIncentiveRegime: (
    variables: DeleteTaxIncentiveRegimeMutationVariables,
  ) => Promise<DeleteTaxIncentiveRegimeMutation['deleteTaxIncentiveRegime'] | void>;
};

export const useDeleteTaxIncentiveRegime = (): UseDeleteTaxIncentiveRegime => {
  const { fetching, execute } = useApiMutation({
    document: DeleteTaxIncentiveRegimeDocument,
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
