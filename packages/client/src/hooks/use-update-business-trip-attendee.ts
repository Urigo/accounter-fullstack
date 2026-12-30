import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessTripAttendeeMutation } from '../relay/__generated__/UseUpdateBusinessTripAttendeeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessTripAttendeeMutation> = graphql`
  mutation UseUpdateBusinessTripAttendeeMutation($fields: BusinessTripAttendeeUpdateInput!) {
    updateBusinessTripAttendee(fields: $fields)
  }
`;

type UseUpdateBusinessTripAttendee = {
  fetching: boolean;
  updateBusinessTripAttendee: (
    variables: UseUpdateBusinessTripAttendeeMutation['variables'],
  ) => Promise<
    UseUpdateBusinessTripAttendeeMutation['response']['updateBusinessTripAttendee'] | void
  >;
};

const NOTIFICATION_ID = 'updateBusinessTripAttendee';

export const useUpdateBusinessTripAttendee = (): UseUpdateBusinessTripAttendee => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Updating trip attendee'),
    errorMessage: t('Error updating business trip attendee'),
    select: data => data.updateBusinessTripAttendee,
    successToast: { description: t('Business trip attendee was updated') },
  });

  return {
    fetching,
    updateBusinessTripAttendee: execute,
  };
};
