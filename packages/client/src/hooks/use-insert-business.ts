import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInsertBusinessMutation } from '../relay/__generated__/UseInsertBusinessMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertBusinessMutation> = graphql`
  mutation UseInsertBusinessMutation($fields: InsertNewBusinessInput!) {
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
  UseInsertBusinessMutation['response']['insertNewBusiness'],
  { __typename: 'LtdFinancialEntity' }
>;

type UseInsertBusiness = {
  fetching: boolean;
  insertBusiness: (
    variables: UseInsertBusinessMutation['variables'],
  ) => Promise<InsertBusinessSuccessfulResult | void>;
};

const NOTIFICATION_ID = 'insertNewBusiness';

export const useInsertBusiness = (): UseInsertBusiness => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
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
