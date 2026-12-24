import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseClaimInvitationMutation } from '../relay/__generated__/UseClaimInvitationMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseClaimInvitationMutation> = graphql`
  mutation UseClaimInvitationMutation($invitationId: UUID!) {
    claimInvitation(invitationId: $invitationId) {
      success
      businessId
      roleId
    }
  }
`;

type UseClaimInvitation = {
  fetching: boolean;
  error: ResponseError | undefined;
  claimInvitation: (
    invitationId: string,
  ) => Promise<UseClaimInvitationMutation['response']['claimInvitation'] | void>;
};

const NOTIFICATION_ID = 'claimInvitation';

export const useClaimInvitation = (): UseClaimInvitation => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    // Claiming links a membership and unblocks (or deletes) an Auth0 placeholder
    // user, so a double-click is worth stopping. Unlike `acceptInvitation`, whose
    // repeat reports TOKEN_ALREADY_USED, a second claim finds the invitation
    // already accepted and answers with the deliberately vague "not available for
    // your account" — alarming wording for someone who just succeeded.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.invitationId}`,
    loadingMessage: t('Joining business'),
    errorMessage: t('Error joining business'),
    select: data => data.claimInvitation,
    successToast: { description: t('Invitation accepted successfully') },
    errorToast: { duration: 10_000 },
  });

  const claimInvitation = useCallback(
    (invitationId: string) => execute({ invitationId }),
    [execute],
  );

  return { fetching, error, claimInvitation };
};
