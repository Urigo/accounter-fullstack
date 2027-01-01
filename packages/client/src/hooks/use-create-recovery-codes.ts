import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { refusedForReauth } from '../helpers/account-changes.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreateRecoveryCodesMutation } from '../relay/__generated__/UseCreateRecoveryCodesMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreateRecoveryCodesMutation> = graphql`
  mutation UseCreateRecoveryCodesMutation {
    createRecoveryCodes {
      codes
      account {
        id
        ...SecondStepCard_account
      }
    }
  }
`;

type UseCreateRecoveryCodes = {
  fetching: boolean;
  /** Resolves to the codes, which cannot be read again. */
  createRecoveryCodes: () => Promise<readonly string[] | 'REAUTH_REQUIRED' | void>;
};

const NOTIFICATION_ID = 'createRecoveryCodes';

/** Replaces the recovery codes: the earlier ones stop working. */
export const useCreateRecoveryCodes = (): UseCreateRecoveryCodes => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Creating the recovery codes'),
    errorMessage: t(
      'Error creating the recovery codes. The ones you have may have stopped working, so try again.',
    ),
    select: (data): readonly string[] | 'REAUTH_REQUIRED' => data.createRecoveryCodes.codes,
    refusal: refusedForReauth,
    // The codes show up in its place. Without a notice after it, the first one would stay.
    successToast: false,
    onSuccess: () => toast.dismiss(NOTIFICATION_ID),
  });

  const createRecoveryCodes = useCallback(() => execute({}), [execute]);

  return { fetching, createRecoveryCodes };
};
