import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteDepreciationDisposalMutation } from '../relay/__generated__/UseDeleteDepreciationDisposalMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteDepreciationDisposalMutation> = graphql`
  mutation UseDeleteDepreciationDisposalMutation($id: UUID!) {
    deleteDepreciationDisposal(id: $id)
  }
`;

type UseDeleteDepreciationDisposal = {
  fetching: boolean;
  deleteDepreciationDisposal: (
    variables: UseDeleteDepreciationDisposalMutation['variables'],
  ) => Promise<
    UseDeleteDepreciationDisposalMutation['response']['deleteDepreciationDisposal'] | void
  >;
};

export const useDeleteDepreciationDisposal = (): UseDeleteDepreciationDisposal => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `deleteDepreciationDisposal-${variables.id}`,
    loadingMessage: t('Deleting asset disposal'),
    errorMessage: t('Error deleting asset disposal'),
    select: data => data.deleteDepreciationDisposal,
    successToast: { description: t('Asset disposal was deleted') },
  });

  return { fetching, deleteDepreciationDisposal: execute };
};
