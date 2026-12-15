import {
  SetNetSuiteCredentialsDocument,
  type SetNetSuiteCredentialsMutation,
  type SetNetSuiteCredentialsMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetNetSuiteCredentials(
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

type SetNetSuiteCredentialsResult = SetNetSuiteCredentialsMutation['setNetSuiteCredentials'];

type UseSetNetSuiteCredentials = {
  fetching: boolean;
  setCredentials: (
    variables: SetNetSuiteCredentialsMutationVariables,
  ) => Promise<SetNetSuiteCredentialsResult | void>;
};

const NOTIFICATION_ID = 'set-netsuite-credentials';

export const useSetNetSuiteCredentials = (): UseSetNetSuiteCredentials => {
  const { fetching, execute } = useApiMutation({
    document: SetNetSuiteCredentialsDocument,
    notificationId: NOTIFICATION_ID,
    loadingMessage: 'Saving NetSuite credentials',
    errorMessage: 'Failed to save NetSuite credentials',
    commonErrorPath: 'setNetSuiteCredentials',
    select: data => data.setNetSuiteCredentials,
    successToast: { title: 'NetSuite connected' },
  });

  return { fetching, setCredentials: execute };
};
