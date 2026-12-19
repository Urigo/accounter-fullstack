import {
  DeleteBenefitedIntangibleAssetDocument,
  type DeleteBenefitedIntangibleAssetMutation,
  type DeleteBenefitedIntangibleAssetMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DeleteBenefitedIntangibleAsset($ownerId: UUID, $id: UUID!) {
    deleteBenefitedIntangibleAsset(ownerId: $ownerId, id: $id)
  }
`;

type UseDeleteBenefitedIntangibleAsset = {
  fetching: boolean;
  deleteBenefitedIntangibleAsset: (
    variables: DeleteBenefitedIntangibleAssetMutationVariables,
  ) => Promise<DeleteBenefitedIntangibleAssetMutation['deleteBenefitedIntangibleAsset'] | void>;
};

export const useDeleteBenefitedIntangibleAsset = (): UseDeleteBenefitedIntangibleAsset => {
  const { fetching, execute } = useApiMutation({
    document: DeleteBenefitedIntangibleAssetDocument,
    notificationId: 'deleteBenefitedIntangibleAsset',
    loadingMessage: 'Deleting intangible asset',
    errorMessage: 'Error deleting the intangible asset',
    errorDescription: error =>
      error instanceof Error ? error.message : 'Error deleting the intangible asset',
    select: data => data.deleteBenefitedIntangibleAsset,
    successToast: { description: 'Intangible asset was deleted' },
  });

  return { fetching, deleteBenefitedIntangibleAsset: execute };
};
