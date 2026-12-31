import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateReport1322Mutation } from '../relay/__generated__/UseUpdateReport1322Mutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateReport1322Mutation> = graphql`
  mutation UseUpdateReport1322Mutation($year: Int!, $input: UpdateReport1322Input!) {
    updateReport1322(year: $year, input: $input) {
      id
      ...UseReport1322_report
    }
  }
`;

type UseUpdateReport1322 = {
  fetching: boolean;
  /** Resolves to nothing when the change was not saved */
  updateReport1322: (
    variables: UseUpdateReport1322Mutation['variables'],
  ) => Promise<UseUpdateReport1322Mutation['response']['updateReport1322'] | void>;
};

/**
 * Changes the rules of a year's forms 1322 and 1325, or the values typed over their cells. The
 * answer is the draft computed with the change, so the screen shows it with no further request.
 */
export const useUpdateReport1322 = (): UseUpdateReport1322 => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `updateReport1322-${variables.year}`,
    loadingMessage: t('Saving the change of forms 1322 and 1325'),
    errorMessage: t('Error saving the change of forms 1322 and 1325'),
    select: data => data.updateReport1322,
    successToast: { description: t('The change of forms 1322 and 1325 was saved') },
  });

  return { fetching, updateReport1322: execute };
};
