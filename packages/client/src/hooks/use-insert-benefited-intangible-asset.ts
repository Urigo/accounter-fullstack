import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInsertBenefitedIntangibleAssetMutation } from '../relay/__generated__/UseInsertBenefitedIntangibleAssetMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertBenefitedIntangibleAssetMutation> = graphql`
  mutation UseInsertBenefitedIntangibleAssetMutation(
    $ownerId: UUID
    $input: BenefitedIntangibleAssetInput!
  ) {
    insertBenefitedIntangibleAsset(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

type UseInsertBenefitedIntangibleAsset = {
  fetching: boolean;
  insertBenefitedIntangibleAsset: (
    variables: UseInsertBenefitedIntangibleAssetMutation['variables'],
  ) => Promise<
    UseInsertBenefitedIntangibleAssetMutation['response']['insertBenefitedIntangibleAsset'] | void
  >;
};

export const useInsertBenefitedIntangibleAsset = (): UseInsertBenefitedIntangibleAsset => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'insertBenefitedIntangibleAsset',
    loadingMessage: t('Adding intangible asset'),
    errorMessage: t('Error adding the intangible asset'),
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error adding the intangible asset'),
    // a repeat with identical variables would add the same asset twice
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    select: data => data.insertBenefitedIntangibleAsset,
    successToast: { description: t('Intangible asset was added') },
  });

  return { fetching, insertBenefitedIntangibleAsset: execute };
};
