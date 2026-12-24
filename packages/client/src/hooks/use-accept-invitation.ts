import { useCallback } from 'react';
import { graphql } from 'react-relay';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseAcceptInvitationMutation } from '../relay/__generated__/UseAcceptInvitationMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAcceptInvitationMutation> = graphql`
  mutation UseAcceptInvitationMutation($token: String!) {
    acceptInvitation(token: $token) {
      success
      businessId
      roleId
    }
  }
`;

type UseAcceptInvitation = {
  fetching: boolean;
  error: ResponseError | undefined;
  acceptInvitation: (
    token: string,
  ) => Promise<UseAcceptInvitationMutation['response']['acceptInvitation'] | void>;
};

const NOTIFICATION_ID = 'acceptInvitation';

export const useAcceptInvitation = (): UseAcceptInvitation => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Accepting invitation'),
    errorMessage: t('Error accepting invitation'),
    select: data => data.acceptInvitation,
    successToast: { description: t('Invitation accepted successfully') },
    errorToast: { duration: 10_000 },
  });

  const acceptInvitation = useCallback((token: string) => execute({ token }), [execute]);

  return {
    fetching,
    error,
    acceptInvitation,
  };
};
