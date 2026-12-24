import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseInsertBusinessTripAttendeeMutation } from '../relay/__generated__/UseInsertBusinessTripAttendeeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertBusinessTripAttendeeMutation> = graphql`
  mutation UseInsertBusinessTripAttendeeMutation($fields: InsertBusinessTripAttendeeInput!) {
    insertBusinessTripAttendee(fields: $fields)
  }
`;

type UseInsertBusinessTripAttendee = {
  fetching: boolean;
  insertBusinessTripAttendee: (
    variables: UseInsertBusinessTripAttendeeMutation['variables'],
  ) => Promise<
    UseInsertBusinessTripAttendeeMutation['response']['insertBusinessTripAttendee'] | void
  >;
};

const NOTIFICATION_ID = 'insertBusinessTripAttendee';

export const useInsertBusinessTripAttendee = (): UseInsertBusinessTripAttendee => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Adding attendee'),
    errorMessage: t('Error adding attendee to business trip'),
    select: data => data.insertBusinessTripAttendee,
    successToast: { description: t('Attendee was added to the business trip') },
  });

  return {
    fetching,
    insertBusinessTripAttendee: execute,
  };
};
