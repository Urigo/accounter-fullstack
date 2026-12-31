import { useCallback } from 'react';
import { graphql } from 'react-relay';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseRemoveBusinessUserMutation } from '../relay/__generated__/UseRemoveBusinessUserMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRemoveBusinessUserMutation> = graphql`
  mutation UseRemoveBusinessUserMutation($userId: ID!) {
    removeBusinessUser(userId: $userId)
  }
`;

type UseRemoveBusinessUser = {
  fetching: boolean;
  error: ResponseError | undefined;
  removeBusinessUser: (
    userId: string,
  ) => Promise<UseRemoveBusinessUserMutation['response']['removeBusinessUser'] | void>;
};

const NOTIFICATION_ID = 'removeBusinessUser';

export const useRemoveBusinessUser = (): UseRemoveBusinessUser => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Removing user'),
    errorMessage: t('Error removing user'),
    select: data => data.removeBusinessUser,
    // A `false` is not a failure to report through the error path: the mutation resolved, and
    // callers refetch on it so the stale row is dropped. It only needs its own notification.
    successToast: removed =>
      removed
        ? { description: t('User removed successfully') }
        : {
            variant: 'error',
            title: t('Error'),
            description: t('Failed to remove user. They may have already been removed.'),
          },
    errorToast: { duration: 10_000 },
  });

  const removeBusinessUser = useCallback((userId: string) => execute({ userId }), [execute]);

  return {
    fetching,
    error,
    removeBusinessUser,
  };
};
