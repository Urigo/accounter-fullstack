import {
  InsertBenefitedIntangibleAssetDocument,
  type InsertBenefitedIntangibleAssetMutation,
  type InsertBenefitedIntangibleAssetMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation InsertBenefitedIntangibleAsset($ownerId: UUID, $input: BenefitedIntangibleAssetInput!) {
    insertBenefitedIntangibleAsset(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

type UseInsertBenefitedIntangibleAsset = {
  fetching: boolean;
  insertBenefitedIntangibleAsset: (
    variables: InsertBenefitedIntangibleAssetMutationVariables,
  ) => Promise<InsertBenefitedIntangibleAssetMutation['insertBenefitedIntangibleAsset'] | void>;
};

export const useInsertBenefitedIntangibleAsset = (): UseInsertBenefitedIntangibleAsset => {
  const { fetching, execute } = useApiMutation({
    document: InsertBenefitedIntangibleAssetDocument,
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
