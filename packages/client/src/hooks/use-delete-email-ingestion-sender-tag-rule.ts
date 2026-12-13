import {
  DeleteEmailIngestionSenderTagRuleDocument,
  type DeleteEmailIngestionSenderTagRuleMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DeleteEmailIngestionSenderTagRule($id: UUID!) {
    deleteEmailIngestionSenderTagRule(id: $id)
  }
`;

type UseDeleteEmailIngestionSenderTagRule = {
  fetching: boolean;
  deleteSenderTagRule: (
    variables: DeleteEmailIngestionSenderTagRuleMutationVariables,
  ) => Promise<boolean | void>;
};

export const useDeleteEmailIngestionSenderTagRule = (): UseDeleteEmailIngestionSenderTagRule => {
  const { fetching, execute } = useApiMutation({
    document: DeleteEmailIngestionSenderTagRuleDocument,
    notificationId: variables => `deleteEmailIngestionSenderTagRule-${variables.id}`,
    loadingMessage: 'Deleting sender tag rule',
    errorMessage: 'Error deleting the sender tag rule',
    select: data => data.deleteEmailIngestionSenderTagRule,
    successToast: deleted =>
      deleted
        ? { description: 'Sender tag rule was deleted' }
        : { description: 'The rule no longer exists', variant: 'warning' },
  });

  return { fetching, deleteSenderTagRule: execute };
};
