import {
  UpdateBusinessTripAttendeeDocument,
  type UpdateBusinessTripAttendeeMutation,
  type UpdateBusinessTripAttendeeMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateBusinessTripAttendee($fields: BusinessTripAttendeeUpdateInput!) {
    updateBusinessTripAttendee(fields: $fields)
  }
`;

type UseUpdateBusinessTripAttendee = {
  fetching: boolean;
  updateBusinessTripAttendee: (
    variables: UpdateBusinessTripAttendeeMutationVariables,
  ) => Promise<UpdateBusinessTripAttendeeMutation['updateBusinessTripAttendee'] | void>;
};

const NOTIFICATION_ID = 'updateBusinessTripAttendee';

export const useUpdateBusinessTripAttendee = (): UseUpdateBusinessTripAttendee => {
  // TODO: add authentication
  // TODO: add local data update method after update

  const { fetching, execute } = useApiMutation({
    document: UpdateBusinessTripAttendeeDocument,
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
