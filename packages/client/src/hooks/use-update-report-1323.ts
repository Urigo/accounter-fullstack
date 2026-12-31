import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateReport1323Mutation } from '../relay/__generated__/UseUpdateReport1323Mutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateReport1323Mutation> = graphql`
  mutation UseUpdateReport1323Mutation($year: Int!, $input: UpdateReport1323Input!) {
    updateReport1323(year: $year, input: $input) {
      id
      ...UseReport1323_report
    }
  }
`;

type UseUpdateReport1323 = {
  fetching: boolean;
  /** Resolves to nothing when the change was not saved */
  updateReport1323: (
    variables: UseUpdateReport1323Mutation['variables'],
  ) => Promise<UseUpdateReport1323Mutation['response']['updateReport1323'] | void>;
};

/**
 * Changes the values typed in a year's form 1323. The
 * answer is the draft computed with the change, so the screen shows it with no further request.
 */
export const useUpdateReport1323 = (): UseUpdateReport1323 => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `updateReport1323-${variables.year}`,
    loadingMessage: t('Saving the change of form 1323'),
    errorMessage: t('Error saving the change of form 1323'),
    select: data => data.updateReport1323,
    successToast: { description: t('The change of form 1323 was saved') },
  });

  return { fetching, updateReport1323: execute };
};
