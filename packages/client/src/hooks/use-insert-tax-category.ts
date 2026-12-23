import {
  InsertTaxCategoryDocument,
  type InsertTaxCategoryMutation,
  type InsertTaxCategoryMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation InsertTaxCategory($fields: InsertTaxCategoryInput!) {
    insertTaxCategory(fields: $fields) {
      id
      name
    }
  }
`;

type InsertTaxCategorySuccessfulResult = InsertTaxCategoryMutation['insertTaxCategory'];

type UseInsertTaxCategory = {
  fetching: boolean;
  insertTaxCategory: (
    variables: InsertTaxCategoryMutationVariables,
  ) => Promise<InsertTaxCategorySuccessfulResult | void>;
};

const NOTIFICATION_ID = 'insertTaxCategory';

export const useInsertTaxCategory = (): UseInsertTaxCategory => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    document: InsertTaxCategoryDocument,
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
