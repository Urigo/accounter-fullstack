import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInsertTaxCategoryMutation } from '../relay/__generated__/UseInsertTaxCategoryMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertTaxCategoryMutation> = graphql`
  mutation UseInsertTaxCategoryMutation($fields: InsertTaxCategoryInput!) {
    insertTaxCategory(fields: $fields) {
      id
      name
    }
  }
`;

type InsertTaxCategorySuccessfulResult =
  UseInsertTaxCategoryMutation['response']['insertTaxCategory'];

type UseInsertTaxCategory = {
  fetching: boolean;
  insertTaxCategory: (
    variables: UseInsertTaxCategoryMutation['variables'],
  ) => Promise<InsertTaxCategorySuccessfulResult | void>;
};

const NOTIFICATION_ID = 'insertTaxCategory';

export const useInsertTaxCategory = (): UseInsertTaxCategory => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Adding Tax Category'),
    errorMessage: t('Error creating tax category'),
    select: data => data.insertTaxCategory,
    successToast: taxCategory => ({
      description: t('{name} was created', { name: taxCategory.name }),
    }),
  });

  return {
    fetching,
    insertTaxCategory: execute,
  };
};
