import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateAdminContextTaxCategoryMutation } from '../relay/__generated__/UseUpdateAdminContextTaxCategoryMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateAdminContextTaxCategoryMutation> = graphql`
  mutation UseUpdateAdminContextTaxCategoryMutation($context: AdminContextInput!) {
    updateAdminContext(context: $context) {
      id
    }
  }
`;

type UseUpdateAdminContextTaxCategory = {
  fetching: boolean;
  updateAdminContextTaxCategory: (
    variables: UseUpdateAdminContextTaxCategoryMutation['variables'],
  ) => Promise<UseUpdateAdminContextTaxCategoryMutation['response']['updateAdminContext'] | void>;
};

/** Assigns a tax category to one of the admin context's tax category roles */
export const useUpdateAdminContextTaxCategory = (): UseUpdateAdminContextTaxCategory => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'updateAdminContextTaxCategory',
    loadingMessage: t('Saving the tax category setting'),
    errorMessage: t('Error saving the tax category setting'),
    select: data => data.updateAdminContext,
    successToast: { description: t('The tax category setting was saved') },
  });

  return { fetching, updateAdminContextTaxCategory: execute };
};
