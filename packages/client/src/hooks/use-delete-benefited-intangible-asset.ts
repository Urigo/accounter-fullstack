import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteBenefitedIntangibleAssetMutation } from '../relay/__generated__/UseDeleteBenefitedIntangibleAssetMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteBenefitedIntangibleAssetMutation> = graphql`
  mutation UseDeleteBenefitedIntangibleAssetMutation($ownerId: UUID, $id: UUID!) {
    deleteBenefitedIntangibleAsset(ownerId: $ownerId, id: $id)
  }
`;

type UseDeleteBenefitedIntangibleAsset = {
  fetching: boolean;
  deleteBenefitedIntangibleAsset: (
    variables: UseDeleteBenefitedIntangibleAssetMutation['variables'],
  ) => Promise<
    UseDeleteBenefitedIntangibleAssetMutation['response']['deleteBenefitedIntangibleAsset'] | void
  >;
};

export const useDeleteBenefitedIntangibleAsset = (): UseDeleteBenefitedIntangibleAsset => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
