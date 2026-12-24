import { graphql } from 'react-relay';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseRequestWorkspaceMutation } from '../relay/__generated__/UseRequestWorkspaceMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRequestWorkspaceMutation> = graphql`
  mutation UseRequestWorkspaceMutation($input: WorkspaceRequestInput!) {
    requestWorkspace(input: $input) {
      id
      email
      companyName
      companyNumber
      banks
      accountant
      note
      status
      declineReason
      createdAt
      businessId
    }
  }
`;

export type WorkspaceRequestDetails = UseRequestWorkspaceMutation['variables']['input'];

type UseRequestWorkspace = {
  fetching: boolean;
  error: ResponseError | undefined;
  requestWorkspace: (
    input: WorkspaceRequestDetails,
  ) => Promise<UseRequestWorkspaceMutation['response']['requestWorkspace'] | void>;
};

const NOTIFICATION_ID = 'requestWorkspace';

const MESSAGE = t('Error sending the request');

/**
 * Sends the signed-in person's request for a workspace. The server takes who is asking from the
 * sign-in, and keeps one open request per person: sending again replaces its details, so a repeat
 * is harmless and needs no dedupe guard.
 */
export const useRequestWorkspace = (): UseRequestWorkspace => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Sending the request'),
    errorMessage: MESSAGE,
    select: data => data.requestWorkspace,
    successToast: { description: t('Request sent') },
    // The server says why (an unverified email, a missing detail): show that, not a generic line.
    errorDescription: e => (e instanceof Error ? e.message : MESSAGE),
    errorToast: { duration: 10_000 },
  });

  return {
    fetching,
    error,
    requestWorkspace: (input: WorkspaceRequestDetails) => execute({ input }),
  };
};
