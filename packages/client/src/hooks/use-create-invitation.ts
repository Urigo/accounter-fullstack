import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { refusedWith } from '../helpers/refused-with.js';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseCreateInvitationMutation } from '../relay/__generated__/UseCreateInvitationMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreateInvitationMutation> = graphql`
  mutation UseCreateInvitationMutation(
    $email: String!
    $roleId: String!
    $inviteRemovedMember: Boolean
  ) {
    createInvitation(email: $email, roleId: $roleId, inviteRemovedMember: $inviteRemovedMember) {
      id
      email
      roleId
      emailSent
      expiresAt
      token
    }
  }
`;

type NewInvitation = UseCreateInvitationMutation['response']['createInvitation'];

type UseCreateInvitation = {
  fetching: boolean;
  error: ResponseError | undefined;
  /**
   * Resolves to `REMOVED_MEMBER` when nobody was invited because somebody who was removed from the
   * business still signs in with the address. `inviteRemovedMember` says that it is still theirs.
   */
  createInvitation: (
    input: UseCreateInvitationMutation['variables'],
  ) => Promise<NewInvitation | 'REMOVED_MEMBER' | void>;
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
    select: (data): NewInvitation | 'REMOVED_MEMBER' => data.createInvitation,
    refusal: refusedWith('REMOVED_MEMBER'),
    successToast: result => ({
      description:
        result !== 'REMOVED_MEMBER' && result.emailSent
          ? t('Invitation emailed to {email}', { email: result.email })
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
