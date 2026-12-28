import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseRevokeAccessTokenMutation } from '../relay/__generated__/UseRevokeAccessTokenMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRevokeAccessTokenMutation> = graphql`
  mutation UseRevokeAccessTokenMutation($id: ID!) {
    revokeAccessToken(id: $id) {
      id
      ...AccessTokensCard_account
    }
  }
`;

type UseRevokeAccessToken = {
  fetching: boolean;
  revokeAccessToken: (id: string) => Promise<unknown>;
};

export const useRevokeAccessToken = (): UseRevokeAccessToken => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'revokeAccessToken',
    loadingMessage: t('Revoking the token'),
    errorMessage: t('Error revoking the token'),
    successToast: { description: t('The token no longer works') },
  });

  const revokeAccessToken = useCallback((id: string) => execute({ id }), [execute]);

  return { fetching, revokeAccessToken };
};
