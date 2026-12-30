import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateReport1344Mutation } from '../relay/__generated__/UseUpdateReport1344Mutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

// It hands back the whole form, computed again, so Relay repaints the screen with nothing read again
const mutation: MutationNode<UseUpdateReport1344Mutation> = graphql`
  mutation UseUpdateReport1344Mutation($year: Int!, $input: Report1344Input!) {
    updateReport1344(year: $year, input: $input) {
      id
      required
      isYearLocked
      issues {
        id
        code
        severity
        message
      }
      ...FormSheet_report1344
    }
  }
`;

type UseUpdateReport1344 = {
  fetching: boolean;
  /** Saves cells of the form; resolves to whether it saved. A failure is reported by a toast. */
  updateReport1344: (variables: UseUpdateReport1344Mutation['variables']) => Promise<boolean>;
};

/**
 * Saves what is typed on the active business's form 1344. What the input leaves out is kept; a null
 * amount goes back to the computed one.
 */
export const useUpdateReport1344 = (): UseUpdateReport1344 => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: ({ year }) => `updateReport1344-${year}`,
    loadingMessage: () => t('Saving form 1344'),
    errorMessage: () => t('Error saving form 1344'),
    select: data => data.updateReport1344.id,
    successToast: (_id, { year }) => ({
      title: t('Saved'),
      description: t('Saved form 1344 for {year}', { year }),
    }),
  });

  const updateReport1344 = useCallback(
    async (variables: UseUpdateReport1344Mutation['variables']) => !!(await execute(variables)),
    [execute],
  );

  return { fetching, updateReport1344 };
};
