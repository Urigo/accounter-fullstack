import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessMutation } from '../relay/__generated__/UseUpdateBusinessMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessMutation> = graphql`
  mutation UseUpdateBusinessMutation(
    $businessId: UUID!
    $ownerId: UUID!
    $fields: UpdateBusinessInput!
  ) {
    updateBusiness(businessId: $businessId, ownerId: $ownerId, fields: $fields) {
      __typename
      ... on LtdFinancialEntity {
        id
        name
        irsCode
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type Business = Extract<
  UseUpdateBusinessMutation['response']['updateBusiness'],
  { __typename: 'LtdFinancialEntity' }
>;

type UseUpdateBusiness = {
  fetching: boolean;
  updateBusiness: (variables: UseUpdateBusinessMutation['variables']) => Promise<Business | void>;
};

const NOTIFICATION_ID = 'updateBusiness';

export const useUpdateBusiness = (): UseUpdateBusiness => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}`,
    loadingMessage: t('Updating business'),
    errorMessage: variables =>
      t('Error updating business ID [{businessId}]', { businessId: variables.businessId }),
    commonErrorPath: 'updateBusiness',
    select: data => data.updateBusiness,
    successToast: { description: t('Business updated') },
  });

  return {
    fetching,
    updateBusiness: execute,
  };
};
