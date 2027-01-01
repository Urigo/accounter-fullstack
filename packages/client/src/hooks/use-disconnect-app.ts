import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDisconnectAppMutation } from '../relay/__generated__/UseDisconnectAppMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDisconnectAppMutation> = graphql`
  mutation UseDisconnectAppMutation($id: ID!) {
    disconnectApp(id: $id) {
      id
      ...ConnectedAppsCard_account
    }
  }
`;

type UseDisconnectApp = {
  fetching: boolean;
  disconnectApp: (id: string) => Promise<unknown>;
};

/** Takes back what an app, such as an AI assistant, was allowed to do for the person. */
export const useDisconnectApp = (): UseDisconnectApp => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'disconnectApp',
    loadingMessage: t('Disconnecting the app'),
    errorMessage: t('Error disconnecting the app'),
    successToast: { description: t('The app can no longer reach your books') },
  });

  const disconnectApp = useCallback((id: string) => execute({ id }), [execute]);

  return { fetching, disconnectApp };
};
