import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteBusinessTripAttendeeMutation } from '../relay/__generated__/UseDeleteBusinessTripAttendeeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteBusinessTripAttendeeMutation> = graphql`
  mutation UseDeleteBusinessTripAttendeeMutation($fields: DeleteBusinessTripAttendeeInput!) {
    deleteBusinessTripAttendee(fields: $fields)
  }
`;

type UseDeleteBusinessTripAttendee = {
  fetching: boolean;
  deleteBusinessTripAttendee: (
    variables: UseDeleteBusinessTripAttendeeMutation['variables'],
  ) => Promise<
    UseDeleteBusinessTripAttendeeMutation['response']['deleteBusinessTripAttendee'] | void
  >;
};

const NOTIFICATION_ID = 'deleteBusinessTripAttendee';

export const useDeleteBusinessTripAttendee = (): UseDeleteBusinessTripAttendee => {
  // TODO: add authentication
  // TODO: add local data delete method after delete

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Removing business trip attendee'),
    errorMessage: t('Error removing business trip attendee'),
    select: data => data.deleteBusinessTripAttendee,
    successToast: { description: t('Business trip attendee was removed') },
  });

  return {
    fetching,
    deleteBusinessTripAttendee: execute,
  };
};
