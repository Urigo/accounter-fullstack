import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddDepreciationDisposalMutation } from '../relay/__generated__/UseAddDepreciationDisposalMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddDepreciationDisposalMutation> = graphql`
  mutation UseAddDepreciationDisposalMutation($input: InsertDepreciationDisposalInput!) {
    insertDepreciationDisposal(input: $input) {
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

type UseAddDepreciationDisposal = {
  fetching: boolean;
  addDepreciationDisposal: (
    variables: UseAddDepreciationDisposalMutation['variables'],
  ) => Promise<UseAddDepreciationDisposalMutation['response']['insertDepreciationDisposal'] | void>;
};

export const useAddDepreciationDisposal = (): UseAddDepreciationDisposal => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: 'insertDepreciationDisposal',
    loadingMessage: t('Recording asset disposal'),
    errorMessage: t('Error recording asset disposal'),
    commonErrorPath: 'insertDepreciationDisposal',
    select: data => data.insertDepreciationDisposal,
    successToast: { description: t('Asset disposal was recorded') },
  });

  return { fetching, addDepreciationDisposal: execute };
};
