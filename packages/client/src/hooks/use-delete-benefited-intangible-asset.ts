import {
  DeleteBenefitedIntangibleAssetDocument,
  type DeleteBenefitedIntangibleAssetMutation,
  type DeleteBenefitedIntangibleAssetMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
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
    loadingMessage: t('Deleting intangible asset'),
    errorMessage: t('Error deleting the intangible asset'),
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error deleting the intangible asset'),
    select: data => data.deleteBenefitedIntangibleAsset,
    successToast: { description: t('Intangible asset was deleted') },
  });

  return { fetching, deleteBenefitedIntangibleAsset: execute };
};
