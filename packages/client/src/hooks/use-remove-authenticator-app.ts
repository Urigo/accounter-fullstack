import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { refusedRemoval, type AccountRemoval } from '../helpers/account-changes.js';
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
  removeAuthenticatorApp: () => Promise<AccountRemoval | void>;
};

/** Removes the authenticator app, and with it the recovery codes that stood in for it. */
export const useRemoveAuthenticatorApp = (): UseRemoveAuthenticatorApp => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'removeAuthenticatorApp',
    loadingMessage: t('Removing the authenticator app'),
    errorMessage: t('Error removing the authenticator app'),
    select: (): AccountRemoval => 'DONE',
    refusal: refusedRemoval,
    successToast: { description: t('Its codes no longer sign you in.') },
  });

  const removeAuthenticatorApp = useCallback(() => execute({}), [execute]);

  return { fetching, removeAuthenticatorApp };
};
