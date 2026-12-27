import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetDepreciationCategoryAccountMutation } from '../relay/__generated__/UseSetDepreciationCategoryAccountMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetDepreciationCategoryAccountMutation> = graphql`
  mutation UseSetDepreciationCategoryAccountMutation($input: SetDepreciationCategoryAccountInput!) {
    setDepreciationCategoryAccount(input: $input) {
      id
    }
  }
`;

type UseSetDepreciationCategoryAccount = {
  fetching: boolean;
  setDepreciationCategoryAccount: (
    variables: UseSetDepreciationCategoryAccountMutation['variables'],
  ) => Promise<
    UseSetDepreciationCategoryAccountMutation['response']['setDepreciationCategoryAccount'] | void
  >;
};

/** Saves the accumulated depreciation account of a depreciation category from a tax year on */
export const useSetDepreciationCategoryAccount = (): UseSetDepreciationCategoryAccount => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'setDepreciationCategoryAccount',
    loadingMessage: t('Saving the accumulated depreciation account'),
    errorMessage: t('Error saving the accumulated depreciation account'),
    select: data => data.setDepreciationCategoryAccount,
    successToast: { description: t('The accumulated depreciation account was saved') },
  });

  return { fetching, setDepreciationCategoryAccount: execute };
};
