import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { refusedForReauth } from '../helpers/account-changes.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreateAccessTokenMutation } from '../relay/__generated__/UseCreateAccessTokenMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreateAccessTokenMutation> = graphql`
  mutation UseCreateAccessTokenMutation($input: CreateAccessTokenInput!) {
    createAccessToken(input: $input) {
      token
      account {
        id
        ...AccessTokensCard_account
      }
    }
  }
`;

export type NewAccessToken = UseCreateAccessTokenMutation['variables']['input'];

type UseCreateAccessToken = {
  fetching: boolean;
  /** Resolves to the token, which cannot be read again. */
  createAccessToken: (
    input: NewAccessToken,
  ) => Promise<{ token: string } | 'REAUTH_REQUIRED' | void>;
};

const NOTIFICATION_ID = 'createAccessToken';

/** Makes a token that lets a program work in Accounter as the person. */
export const useCreateAccessToken = (): UseCreateAccessToken => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Creating the token'),
    errorMessage: t('Error creating the token'),
    select: (data): { token: string } | 'REAUTH_REQUIRED' => ({
      token: data.createAccessToken.token,
    }),
    refusal: refusedForReauth,
    // The token shows up in its place. Without a notice after it, the first one would stay.
    successToast: false,
    onSuccess: () => toast.dismiss(NOTIFICATION_ID),
  });

  const createAccessToken = useCallback((input: NewAccessToken) => execute({ input }), [execute]);

  return { fetching, createAccessToken };
};
