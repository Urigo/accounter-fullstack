import { graphql } from 'react-relay';
import type { BootstrapClientInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseBootstrapNewClientMutation } from '../relay/__generated__/UseBootstrapNewClientMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseBootstrapNewClientMutation> = graphql`
  mutation UseBootstrapNewClientMutation($input: BootstrapClientInput!) {
    bootstrapNewClient(input: $input) {
      id
      invitationToken
      invitationEmailSent
      business {
        id
        name
      }
    }
  }
`;

type UseBootstrapNewClient = {
  fetching: boolean;
  error: ResponseError | undefined;
  bootstrapNewClient: (input: {
    input: BootstrapClientInput;
  }) => Promise<UseBootstrapNewClientMutation['response']['bootstrapNewClient'] | void>;
};

const NOTIFICATION_ID = 'bootstrapNewClient';

const MESSAGE = t('Error creating tenant');

/** Creates a client tenant and its owner's invitation. Super-admin only (checked by the server). */
export const useBootstrapNewClient = (): UseBootstrapNewClient => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    // Creates a tenant and invites its owner: an accidental double submit must not run it twice.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Creating tenant'),
    errorMessage: MESSAGE,
    select: data => data.bootstrapNewClient,
    successToast: { description: t('Tenant created') },
    errorDescription: e => (e instanceof Error ? e.message : MESSAGE),
    errorToast: { duration: 10_000 },
  });

  return {
    fetching,
    error,
    bootstrapNewClient: execute,
  };
};
