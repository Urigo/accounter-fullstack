import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteEmailIngestionSenderTagRuleMutation } from '../relay/__generated__/UseDeleteEmailIngestionSenderTagRuleMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteEmailIngestionSenderTagRuleMutation> = graphql`
  mutation UseDeleteEmailIngestionSenderTagRuleMutation($id: UUID!) {
    deleteEmailIngestionSenderTagRule(id: $id)
  }
`;

type UseDeleteEmailIngestionSenderTagRule = {
  fetching: boolean;
  deleteSenderTagRule: (
    variables: UseDeleteEmailIngestionSenderTagRuleMutation['variables'],
  ) => Promise<boolean | void>;
};

export const useDeleteEmailIngestionSenderTagRule = (): UseDeleteEmailIngestionSenderTagRule => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `deleteEmailIngestionSenderTagRule-${variables.id}`,
    loadingMessage: t('Deleting sender tag rule'),
    errorMessage: t('Error deleting the sender tag rule'),
    select: data => data.deleteEmailIngestionSenderTagRule,
    successToast: deleted =>
      deleted
        ? { description: t('Sender tag rule was deleted') }
        : { description: t('The rule no longer exists'), variant: 'warning' },
  });

  return { fetching, deleteSenderTagRule: execute };
};
