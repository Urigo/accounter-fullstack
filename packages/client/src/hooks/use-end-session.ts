import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseEndSessionMutation } from '../relay/__generated__/UseEndSessionMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseEndSessionMutation> = graphql`
  mutation UseEndSessionMutation($id: ID!) {
    endSession(id: $id) {
      id
      ...SessionsCard_account
    }
  }
`;

type UseEndSession = {
  fetching: boolean;
  endSession: (id: string) => Promise<unknown>;
};

/** Signs the person out of one browser. */
export const useEndSession = (): UseEndSession => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'endSession',
    loadingMessage: t('Signing out'),
    errorMessage: t('Error signing out'),
    successToast: { description: t('That browser was signed out') },
  });

  const endSession = useCallback((id: string) => execute({ id }), [execute]);

  return { fetching, endSession };
};
