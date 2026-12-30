import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBenefitedIntangibleAssetMutation } from '../relay/__generated__/UseUpdateBenefitedIntangibleAssetMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBenefitedIntangibleAssetMutation> = graphql`
  mutation UseUpdateBenefitedIntangibleAssetMutation(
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
    variables: UseUpdateBenefitedIntangibleAssetMutation['variables'],
  ) => Promise<
    UseUpdateBenefitedIntangibleAssetMutation['response']['updateBenefitedIntangibleAsset'] | void
  >;
};

export const useUpdateBenefitedIntangibleAsset = (): UseUpdateBenefitedIntangibleAsset => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
