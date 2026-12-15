import {
  UpdateAdminContextTaxCategoryDocument,
  type UpdateAdminContextTaxCategoryMutation,
  type UpdateAdminContextTaxCategoryMutationVariables,
} from '../gql/graphql.js';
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
    loadingMessage: 'Saving the tax category setting',
    errorMessage: 'Error saving the tax category setting',
    select: data => data.updateAdminContext,
    successToast: { description: 'The tax category setting was saved' },
  });

  return { fetching, updateAdminContextTaxCategory: execute };
};
