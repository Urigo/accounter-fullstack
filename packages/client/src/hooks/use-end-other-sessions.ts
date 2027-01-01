import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseEndOtherSessionsMutation } from '../relay/__generated__/UseEndOtherSessionsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseEndOtherSessionsMutation> = graphql`
  mutation UseEndOtherSessionsMutation {
    endOtherSessions {
      id
      ...SessionsCard_account
    }
  }
`;

type UseEndOtherSessions = {
  fetching: boolean;
  endOtherSessions: () => Promise<unknown>;
};

/** Signs the person out of every browser but this one. */
export const useEndOtherSessions = (): UseEndOtherSessions => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'endOtherSessions',
    loadingMessage: t('Signing out'),
    errorMessage: t('Error signing out'),
    successToast: { description: t('You are now signed in only here') },
  });

  const endOtherSessions = useCallback(() => execute({}), [execute]);

  return { fetching, endOtherSessions };
};
