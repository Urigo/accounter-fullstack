import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessTripMutation } from '../relay/__generated__/UseUpdateBusinessTripMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessTripMutation> = graphql`
  mutation UseUpdateBusinessTripMutation($fields: UpdateBusinessTripInput!) {
    updateBusinessTrip(fields: $fields)
  }
`;

/** Changes what a trip is: its name, where it went, what for and its stops. */
export function useUpdateBusinessTrip(): {
  fetching: boolean;
  updateBusinessTrip: (
    fields: UseUpdateBusinessTripMutation['variables']['fields'],
  ) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'updateBusinessTrip',
    loadingMessage: t('Saving the trip'),
    errorMessage: t('Could not save the trip'),
    select: data => data.updateBusinessTrip,
    successToast: { description: t('The trip was saved') },
  });

  return {
    fetching,
    updateBusinessTrip: async fields => !!(await execute({ fields })),
  };
}
