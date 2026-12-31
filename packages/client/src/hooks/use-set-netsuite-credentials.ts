import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetNetsuiteCredentialsMutation } from '../relay/__generated__/UseSetNetsuiteCredentialsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetNetsuiteCredentialsMutation> = graphql`
  mutation UseSetNetsuiteCredentialsMutation(
    $accountId: String!
    $clientId: String!
    $certificateId: String!
    $privateKey: String!
  ) {
    setNetSuiteCredentials(
      accountId: $accountId
      clientId: $clientId
      certificateId: $certificateId
      privateKey: $privateKey
    ) {
      ... on ProviderCredentialResult {
        id
        provider
        configuredAt
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type SetNetSuiteCredentialsResult =
  UseSetNetsuiteCredentialsMutation['response']['setNetSuiteCredentials'];

type UseSetNetSuiteCredentials = {
  fetching: boolean;
  setCredentials: (
    variables: UseSetNetsuiteCredentialsMutation['variables'],
  ) => Promise<SetNetSuiteCredentialsResult | void>;
};

const NOTIFICATION_ID = 'set-netsuite-credentials';

export const useSetNetSuiteCredentials = (): UseSetNetSuiteCredentials => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Saving NetSuite credentials'),
    errorMessage: t('Failed to save NetSuite credentials'),
    commonErrorPath: 'setNetSuiteCredentials',
    select: data => data.setNetSuiteCredentials,
    successToast: { title: t('NetSuite connected') },
  });

  return { fetching, setCredentials: execute };
};
