import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseRenamePasskeyMutation } from '../relay/__generated__/UseRenamePasskeyMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRenamePasskeyMutation> = graphql`
  mutation UseRenamePasskeyMutation($id: ID!, $name: String!) {
    renamePasskey(id: $id, name: $name) {
      id
      ...SignInMethodsCard_account
    }
  }
`;

type UseRenamePasskey = {
  fetching: boolean;
  renamePasskey: (passkey: UseRenamePasskeyMutation['variables']) => Promise<true | void>;
};

export const useRenamePasskey = (): UseRenamePasskey => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'renamePasskey',
    loadingMessage: t('Renaming the passkey'),
    errorMessage: t('Error renaming the passkey'),
    select: () => true as const,
    successToast: { description: t('The passkey was renamed') },
  });

  return { fetching, renamePasskey: execute };
};
