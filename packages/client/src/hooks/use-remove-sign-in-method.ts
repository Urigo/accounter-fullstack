import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { refusedRemoval, type AccountRemoval } from '../helpers/account-changes.js';
import { t } from '../i18n/index.js';
import type { UseRemoveSignInMethodMutation } from '../relay/__generated__/UseRemoveSignInMethodMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRemoveSignInMethodMutation> = graphql`
  mutation UseRemoveSignInMethodMutation($id: ID!) {
    removeSignInMethod(id: $id) {
      id
      ...SignInMethodsCard_account
      ...SecondStepCard_account
      ...SessionsCard_account
    }
  }
`;

type UseRemoveSignInMethod = {
  fetching: boolean;
  removeSignInMethod: (id: string) => Promise<AccountRemoval | void>;
};

/** Removes a way to sign in, which also signs the person out everywhere else. */
export const useRemoveSignInMethod = (): UseRemoveSignInMethod => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'removeSignInMethod',
    loadingMessage: t('Removing the way to sign in'),
    errorMessage: t('Error removing the way to sign in'),
    select: (): AccountRemoval => 'DONE',
    refusal: refusedRemoval,
    successToast: {
      description: t('It no longer signs in to your account. You were signed out everywhere else.'),
    },
  });

  const removeSignInMethod = useCallback((id: string) => execute({ id }), [execute]);

  return { fetching, removeSignInMethod };
};
