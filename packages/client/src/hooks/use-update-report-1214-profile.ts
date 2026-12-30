import { useCallback, useRef } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateReport1214ProfileMutation } from '../relay/__generated__/UseUpdateReport1214ProfileMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateReport1214ProfileMutation> = graphql`
  mutation UseUpdateReport1214ProfileMutation($year: Int!, $input: Report1214ProfileInput!) {
    updateReport1214Profile(year: $year, input: $input) {
      id
      updatedAt
    }
  }
`;

type UseUpdateReport1214Profile = {
  fetching: boolean;
  /**
   * Saves the given profile blocks; resolves to `true` once saved. `blockName` names what is saved
   * in the notifications (e.g. "company details"). A failure is reported by the error toast, which
   * carries the server's message.
   */
  updateReport1214Profile: (
    variables: UseUpdateReport1214ProfileMutation['variables'],
    blockName: string,
  ) => Promise<boolean>;
};

/**
 * Saves blocks of the active business's form 1214 profile. Each provided block replaces the stored
 * one and `null` clears it, so callers send whole blocks. `ownerId` is left out: the server writes
 * the active business's profile only.
 */
export const useUpdateReport1214Profile = (): UseUpdateReport1214Profile => {
  // Read by the notification callbacks, which only get the GraphQL variables
  const blockName = useRef('profile');
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `updateReport1214Profile-${variables.year}-${blockName.current}`,
    loadingMessage: () => t('Saving the form 1214 {current}', { current: blockName.current }),
    errorMessage: () => t('Error saving the form 1214 {current}', { current: blockName.current }),
    select: (): true => true,
    successToast: (_result, variables) => ({
      title: t('Saved'),
      description: t('Saved the form 1214 {current} for {year}', {
        current: blockName.current,
        year: variables.year,
      }),
    }),
  });

  const updateReport1214Profile = useCallback(
    async (variables: UseUpdateReport1214ProfileMutation['variables'], name: string) => {
      blockName.current = name;
      return (await execute(variables)) === true;
    },
    [execute],
  );

  return { fetching, updateReport1214Profile };
};
