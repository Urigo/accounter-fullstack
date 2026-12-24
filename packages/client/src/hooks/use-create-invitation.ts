import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseCreateInvitationMutation } from '../relay/__generated__/UseCreateInvitationMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreateInvitationMutation> = graphql`
  mutation UseCreateInvitationMutation($email: String!, $roleId: String!) {
    createInvitation(email: $email, roleId: $roleId) {
      id
      email
      roleId
      emailSent
      expiresAt
      token
    }
  }
`;

type UseCreateInvitation = {
  fetching: boolean;
  error: ResponseError | undefined;
  createInvitation: (input: {
    email: string;
    roleId: string;
  }) => Promise<UseCreateInvitationMutation['response']['createInvitation'] | void>;
};

const NOTIFICATION_ID = 'createInvitation';

const MESSAGE = t('Error creating invitation');

export const useCreateInvitation = (): UseCreateInvitation => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Creating invitation'),
    errorMessage: MESSAGE,
    select: data => data.createInvitation,
    successToast: ({ email, emailSent }) => ({
      description: emailSent
        ? t('Invitation emailed to {email}', { email })
        : t('Invitation created: copy the link and send it'),
    }),
    // Surface the specific server message (e.g. "An active invitation already
    // exists for this user") so the user understands why it failed.
    errorDescription: e => (e instanceof Error ? e.message : MESSAGE),
    errorToast: { duration: 10_000 },
  });

  return {
    fetching,
    error,
    createInvitation: execute,
  };
};
