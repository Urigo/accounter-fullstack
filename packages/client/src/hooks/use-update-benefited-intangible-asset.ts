import {
  UpdateBenefitedIntangibleAssetDocument,
  type UpdateBenefitedIntangibleAssetMutation,
  type UpdateBenefitedIntangibleAssetMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateBenefitedIntangibleAsset(
    $ownerId: UUID
    $id: UUID!
    $input: BenefitedIntangibleAssetInput!
  ) {
    updateBenefitedIntangibleAsset(ownerId: $ownerId, id: $id, input: $input) {
      id
    }
  }
`;

type UseUpdateBenefitedIntangibleAsset = {
  fetching: boolean;
  updateBenefitedIntangibleAsset: (
    variables: UpdateBenefitedIntangibleAssetMutationVariables,
  ) => Promise<UpdateBenefitedIntangibleAssetMutation['updateBenefitedIntangibleAsset'] | void>;
};

export const useUpdateBenefitedIntangibleAsset = (): UseUpdateBenefitedIntangibleAsset => {
  const { fetching, execute } = useApiMutation({
    document: UpdateBenefitedIntangibleAssetDocument,
    notificationId: 'updateBenefitedIntangibleAsset',
    loadingMessage: t('Saving intangible asset'),
    errorMessage: t('Error saving the intangible asset'),
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error saving the intangible asset'),
    select: data => data.updateBenefitedIntangibleAsset,
    successToast: { description: t('Intangible asset was saved') },
  });

  return { fetching, updateBenefitedIntangibleAsset: execute };
};
