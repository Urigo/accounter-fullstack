import { graphql } from 'react-relay';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseDeclineWorkspaceRequestMutation } from '../relay/__generated__/UseDeclineWorkspaceRequestMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeclineWorkspaceRequestMutation> = graphql`
  mutation UseDeclineWorkspaceRequestMutation($id: UUID!, $reason: String) {
    declineWorkspaceRequest(id: $id, reason: $reason) {
      id
      status
      declineReason
      decidedAt
    }
  }
`;

type UseDeclineWorkspaceRequest = {
  fetching: boolean;
  error: ResponseError | undefined;
  declineWorkspaceRequest: (
    variables: UseDeclineWorkspaceRequestMutation['variables'],
  ) => Promise<UseDeclineWorkspaceRequestMutation['response']['declineWorkspaceRequest'] | void>;
};

const NOTIFICATION_ID = 'declineWorkspaceRequest';

const MESSAGE = t('Error declining the request');

/** Declines an open workspace request. Super-admin only (checked by the server). */
export const useDeclineWorkspaceRequest = (): UseDeclineWorkspaceRequest => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.id}`,
    loadingMessage: t('Declining the request'),
    errorMessage: MESSAGE,
    select: data => data.declineWorkspaceRequest,
    successToast: { description: t('Request declined') },
    errorDescription: e => (e instanceof Error ? e.message : MESSAGE),
    errorToast: { duration: 10_000 },
  });

  return { fetching, error, declineWorkspaceRequest: execute };
};
