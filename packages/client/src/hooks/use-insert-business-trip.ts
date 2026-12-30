import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseInsertBusinessTripMutation } from '../relay/__generated__/UseInsertBusinessTripMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertBusinessTripMutation> = graphql`
  mutation UseInsertBusinessTripMutation($fields: InsertBusinessTripInput!) {
    insertBusinessTrip(fields: $fields)
  }
`;

type UseInsertBusinessTrip = {
  fetching: boolean;
  insertBusinessTrip: (
    variables: UseInsertBusinessTripMutation['variables'],
  ) => Promise<UseInsertBusinessTripMutation['response']['insertBusinessTrip'] | void>;
};

const NOTIFICATION_ID = 'insertBusinessTrip';

export const useInsertBusinessTrip = (): UseInsertBusinessTrip => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Creating trip'),
    errorMessage: t('Error inserting business trip'),
    select: data => data.insertBusinessTrip,
    successToast: { description: t('Business trip created') },
  });

  return {
    fetching,
    insertBusinessTrip: execute,
  };
};
