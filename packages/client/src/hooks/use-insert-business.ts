import {
  InsertBusinessDocument,
  type InsertBusinessMutation,
  type InsertBusinessMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation InsertBusiness($fields: InsertNewBusinessInput!) {
    insertNewBusiness(fields: $fields) {
      __typename
      ... on LtdFinancialEntity {
        id
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type InsertBusinessSuccessfulResult = Extract<
  InsertBusinessMutation['insertNewBusiness'],
  { __typename: 'LtdFinancialEntity' }
>;

type UseInsertBusiness = {
  fetching: boolean;
  insertBusiness: (
    variables: InsertBusinessMutationVariables,
  ) => Promise<InsertBusinessSuccessfulResult | void>;
};

const NOTIFICATION_ID = 'insertNewBusiness';

export const useInsertBusiness = (): UseInsertBusiness => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    document: InsertBusinessDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.fields.name}`,
    loadingMessage: t('Creating Business...'),
    errorMessage: variables =>
      t('Error creating business [{name}]', { name: variables.fields.name }),
    commonErrorPath: 'insertNewBusiness',
    select: data => data.insertNewBusiness,
    successToast: (_result, variables) => ({
      description: t('Business [{name}] was created', { name: variables.fields.name }),
    }),
  });

  return {
    fetching,
    insertBusiness: execute,
  };
};
