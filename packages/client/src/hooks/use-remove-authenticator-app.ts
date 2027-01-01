import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { refusedForReauth, type AccountChange } from '../helpers/account-changes.js';
import { t } from '../i18n/index.js';
import type { UseRemoveAuthenticatorAppMutation } from '../relay/__generated__/UseRemoveAuthenticatorAppMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRemoveAuthenticatorAppMutation> = graphql`
  mutation UseRemoveAuthenticatorAppMutation {
    removeAuthenticatorApp {
      id
      ...SecondStepCard_account
    }
  }
`;

type UseRemoveAuthenticatorApp = {
  fetching: boolean;
  removeAuthenticatorApp: () => Promise<AccountChange | void>;
};

/** Removes the authenticator app, after which signing in takes no code. */
export const useRemoveAuthenticatorApp = (): UseRemoveAuthenticatorApp => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'removeAuthenticatorApp',
    loadingMessage: t('Removing the authenticator app'),
    errorMessage: t('Error removing the authenticator app'),
    select: (): AccountChange => 'DONE',
    refusal: refusedForReauth,
    successToast: { description: t('Signing in no longer takes a code') },
  });

  const removeAuthenticatorApp = useCallback(() => execute({}), [execute]);

  return { fetching, removeAuthenticatorApp };
};
