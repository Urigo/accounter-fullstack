import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateDepreciationDisposalMutation } from '../relay/__generated__/UseUpdateDepreciationDisposalMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateDepreciationDisposalMutation> = graphql`
  mutation UseUpdateDepreciationDisposalMutation($input: UpdateDepreciationDisposalInput!) {
    updateDepreciationDisposal(input: $input) {
      __typename
      ... on CommonError {
        message
      }
      ... on DepreciationDisposal {
        id
      }
    }
  }
`;

type UseUpdateDepreciationDisposal = {
  fetching: boolean;
  updateDepreciationDisposal: (
    variables: UseUpdateDepreciationDisposalMutation['variables'],
  ) => Promise<
    UseUpdateDepreciationDisposalMutation['response']['updateDepreciationDisposal'] | void
  >;
};

export const useUpdateDepreciationDisposal = (): UseUpdateDepreciationDisposal => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `updateDepreciationDisposal-${variables.input.id}`,
    loadingMessage: t('Updating asset disposal'),
    errorMessage: t('Error updating asset disposal'),
    commonErrorPath: 'updateDepreciationDisposal',
    select: data => data.updateDepreciationDisposal,
    successToast: { description: t('Asset disposal was updated') },
  });

  return { fetching, updateDepreciationDisposal: execute };
};
