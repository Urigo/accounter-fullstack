import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateTaxCategoryMutation } from '../relay/__generated__/UseUpdateTaxCategoryMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

export const updateTaxCategoryMutation: MutationNode<UseUpdateTaxCategoryMutation> = graphql`
  mutation UseUpdateTaxCategoryMutation($taxCategoryId: UUID!, $fields: UpdateTaxCategoryInput!) {
    updateTaxCategory(taxCategoryId: $taxCategoryId, fields: $fields) {
      __typename
      ... on TaxCategory {
        id
        name
        irsCode
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type TaxCategory = Extract<
  UseUpdateTaxCategoryMutation['response']['updateTaxCategory'],
  { __typename: 'TaxCategory' }
>;

type UseUpdateTaxCategory = {
  fetching: boolean;
  updateTaxCategory: (
    variables: UseUpdateTaxCategoryMutation['variables'],
  ) => Promise<TaxCategory | void>;
};

const NOTIFICATION_ID = 'updateTaxCategory';

export const useUpdateTaxCategory = (): UseUpdateTaxCategory => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation: updateTaxCategoryMutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.taxCategoryId}`,
    loadingMessage: t('Uploading Tax Category'),
    errorMessage: t('Error updating tax category'),
    commonErrorPath: 'updateTaxCategory',
    select: data => data.updateTaxCategory,
    successToast: taxCategory => ({
      description: t('{name} was updated', { name: taxCategory.name }),
    }),
  });

  return {
    fetching,
    updateTaxCategory: execute,
  };
};
