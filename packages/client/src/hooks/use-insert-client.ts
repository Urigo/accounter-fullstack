import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseInsertClientMutation } from '../relay/__generated__/UseInsertClientMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertClientMutation> = graphql`
  mutation UseInsertClientMutation($fields: ClientInsertInput!) {
    insertClient(fields: $fields) {
      __typename
      ... on Client {
        id
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type InsertClientSuccessfulResult = Extract<
  UseInsertClientMutation['response']['insertClient'],
  { __typename: 'Client' }
>;

type UseInsertClient = {
  fetching: boolean;
  insertClient: (
    variables: UseInsertClientMutation['variables'],
  ) => Promise<InsertClientSuccessfulResult | void>;
};

const NOTIFICATION_ID = 'insertClient';

export const useInsertClient = (): UseInsertClient => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.fields.businessId}`,
    loadingMessage: t('Creating Client...'),
    errorMessage: variables =>
      t('Error creating client [{businessId}]', { businessId: variables.fields.businessId }),
    commonErrorPath: 'insertClient',
    select: data => data.insertClient,
    successToast: (_result, variables) => ({
      description: t('Client [{businessId}] was created', {
        businessId: variables.fields.businessId,
      }),
    }),
  });

  return {
    fetching,
    insertClient: execute,
  };
};
