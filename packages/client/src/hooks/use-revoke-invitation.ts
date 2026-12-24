import { useCallback } from 'react';
import { graphql } from 'react-relay';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseRevokeInvitationMutation } from '../relay/__generated__/UseRevokeInvitationMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRevokeInvitationMutation> = graphql`
  mutation UseRevokeInvitationMutation($id: ID!) {
    revokeInvitation(id: $id)
  }
`;

type UseRevokeInvitation = {
  fetching: boolean;
  error: ResponseError | undefined;
  revokeInvitation: (
    id: string,
  ) => Promise<UseRevokeInvitationMutation['response']['revokeInvitation'] | void>;
};

const NOTIFICATION_ID = 'revokeInvitation';

export const useRevokeInvitation = (): UseRevokeInvitation => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Revoking invitation'),
    errorMessage: t('Error revoking invitation'),
    select: data => data.revokeInvitation,
    // A `false` is not a failure to report through the error path: the mutation resolved, and
    // callers refetch on it so the stale row is dropped. It only needs its own notification.
    successToast: revoked =>
      revoked
        ? { description: t('Invitation revoked successfully') }
        : {
            variant: 'error',
            title: t('Error'),
            description: t('Failed to revoke invitation. It may have already been revoked.'),
          },
    errorToast: { duration: 10_000 },
  });

  const revokeInvitation = useCallback((id: string) => execute({ id }), [execute]);

  return {
    fetching,
    error,
    revokeInvitation,
  };
};
