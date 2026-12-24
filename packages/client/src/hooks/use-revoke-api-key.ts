import { useCallback } from 'react';
import { graphql } from 'react-relay';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseRevokeApiKeyMutation } from '../relay/__generated__/UseRevokeApiKeyMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRevokeApiKeyMutation> = graphql`
  mutation UseRevokeApiKeyMutation($id: ID!) {
    revokeApiKey(id: $id)
  }
`;

type UseRevokeApiKey = {
  fetching: boolean;
  error: ResponseError | undefined;
  revokeApiKey: (id: string) => Promise<UseRevokeApiKeyMutation['response']['revokeApiKey'] | void>;
};

const NOTIFICATION_ID = 'revokeApiKey';

export const useRevokeApiKey = (): UseRevokeApiKey => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Revoking API key'),
    errorMessage: t('Error revoking API key'),
    select: data => data.revokeApiKey,
    // A `false` is not a failure to report through the error path: the mutation resolved, and
    // callers refetch on it so the stale row is dropped. It only needs its own notification.
    successToast: revoked =>
      revoked
        ? { description: t('API key revoked successfully') }
        : {
            variant: 'error',
            title: t('Error'),
            description: t('Failed to revoke API key. It may have already been revoked.'),
          },
    errorToast: { duration: 10_000 },
  });

  const revokeApiKey = useCallback((id: string) => execute({ id }), [execute]);

  return {
    fetching,
    error,
    revokeApiKey,
  };
};
