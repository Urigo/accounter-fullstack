import {
  UpdateAdminContextTaxCategoryDocument,
  type UpdateAdminContextTaxCategoryMutation,
  type UpdateAdminContextTaxCategoryMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateAdminContextTaxCategory($context: AdminContextInput!) {
    updateAdminContext(context: $context) {
      id
    }
  }
`;

type UseUpdateAdminContextTaxCategory = {
  fetching: boolean;
  updateAdminContextTaxCategory: (
    variables: UpdateAdminContextTaxCategoryMutationVariables,
  ) => Promise<UpdateAdminContextTaxCategoryMutation['updateAdminContext'] | void>;
};

/** Assigns a tax category to one of the admin context's tax category roles */
export const useUpdateAdminContextTaxCategory = (): UseUpdateAdminContextTaxCategory => {
  const { fetching, execute } = useApiMutation({
    document: UpdateAdminContextTaxCategoryDocument,
    notificationId: 'updateAdminContextTaxCategory',
    loadingMessage: t('Saving the tax category setting'),
    errorMessage: t('Error saving the tax category setting'),
    select: data => data.updateAdminContext,
    successToast: { description: t('The tax category setting was saved') },
  });

  return { fetching, updateAdminContextTaxCategory: execute };
};
