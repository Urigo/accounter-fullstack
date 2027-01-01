import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseRemoveDepreciationCategoryAccountMutation } from '../relay/__generated__/UseRemoveDepreciationCategoryAccountMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRemoveDepreciationCategoryAccountMutation> = graphql`
  mutation UseRemoveDepreciationCategoryAccountMutation(
    $categoryId: UUID!
    $effectiveFromYear: Int!
  ) {
    removeDepreciationCategoryAccount(
      categoryId: $categoryId
      effectiveFromYear: $effectiveFromYear
    )
  }
`;

type UseRemoveDepreciationCategoryAccount = {
  fetching: boolean;
  removeDepreciationCategoryAccount: (
    variables: UseRemoveDepreciationCategoryAccountMutation['variables'],
  ) => Promise<boolean | void>;
};

/** Removes the accumulated depreciation account saved for a depreciation category and first year */
export const useRemoveDepreciationCategoryAccount = (): UseRemoveDepreciationCategoryAccount => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'removeDepreciationCategoryAccount',
    loadingMessage: t('Removing the accumulated depreciation account'),
    errorMessage: t('Error removing the accumulated depreciation account'),
    select: data => data.removeDepreciationCategoryAccount,
    successToast: { description: t('The accumulated depreciation account was removed') },
  });

  return { fetching, removeDepreciationCategoryAccount: execute };
};
