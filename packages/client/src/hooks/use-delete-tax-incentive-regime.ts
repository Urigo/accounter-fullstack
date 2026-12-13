import {
  DeleteTaxIncentiveRegimeDocument,
  type DeleteTaxIncentiveRegimeMutation,
  type DeleteTaxIncentiveRegimeMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
    loadingMessage: 'Deleting tax incentive regime',
    errorMessage: 'Error deleting the tax incentive regime',
    errorDescription: error =>
      error instanceof Error ? error.message : 'Error deleting the tax incentive regime',
    select: data => data.deleteTaxIncentiveRegime,
    successToast: { description: 'Tax incentive regime was deleted' },
  });

  return { fetching, deleteTaxIncentiveRegime: execute };
};
