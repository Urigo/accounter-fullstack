import type { CombinedError } from 'urql';
import { CreateInvitationDocument, type CreateInvitationMutation } from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CreateInvitation($email: String!, $roleId: String!) {
    createInvitation(email: $email, roleId: $roleId) {
      id
      email
      roleId
      expiresAt
      token
    }
  }
`;

type UseCreateInvitation = {
  fetching: boolean;
  error: CombinedError | undefined;
  createInvitation: (input: {
    email: string;
    roleId: string;
  }) => Promise<CreateInvitationMutation['createInvitation'] | void>;
};

const NOTIFICATION_ID = 'createInvitation';

const MESSAGE = t('Error creating invitation');

export const useCreateInvitation = (): UseCreateInvitation => {
  const { fetching, error, execute } = useApiMutation({
    document: CreateInvitationDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Creating invitation'),
    errorMessage: MESSAGE,
    select: data => data.createInvitation,
    successToast: { description: t('Invitation created: copy the link and send it') },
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
