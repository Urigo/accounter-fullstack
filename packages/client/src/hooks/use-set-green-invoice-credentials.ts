import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetGreenInvoiceCredentialsMutation } from '../relay/__generated__/UseSetGreenInvoiceCredentialsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetGreenInvoiceCredentialsMutation> = graphql`
  mutation UseSetGreenInvoiceCredentialsMutation($id: String!, $secret: String!) {
    setGreenInvoiceCredentials(id: $id, secret: $secret) {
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

type SetGreenInvoiceCredentialsResult =
  UseSetGreenInvoiceCredentialsMutation['response']['setGreenInvoiceCredentials'];

type UseSetGreenInvoiceCredentials = {
  fetching: boolean;
  setCredentials: (
    variables: UseSetGreenInvoiceCredentialsMutation['variables'],
  ) => Promise<SetGreenInvoiceCredentialsResult | void>;
};

const NOTIFICATION_ID = 'set-green-invoice-credentials';

export const useSetGreenInvoiceCredentials = (): UseSetGreenInvoiceCredentials => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Saving Green Invoice credentials'),
    errorMessage: t('Failed to save Green Invoice credentials'),
    commonErrorPath: 'setGreenInvoiceCredentials',
    select: data => data.setGreenInvoiceCredentials,
    successToast: { title: t('Green Invoice connected') },
  });

  return { fetching, setCredentials: execute };
};
