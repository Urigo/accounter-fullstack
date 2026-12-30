import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateAdminBusinessMutation } from '../relay/__generated__/UseUpdateAdminBusinessMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateAdminBusinessMutation> = graphql`
  mutation UseUpdateAdminBusinessMutation(
    $adminBusinessId: UUID!
    $fields: UpdateAdminBusinessInput!
  ) {
    updateAdminBusiness(businessId: $adminBusinessId, fields: $fields) {
      id
      taxAssessingOffice
      taxRepresentativeName
      taxRepresentativeLicense
      vcInvestmentYear
    }
  }
`;

type AdminBusiness = UseUpdateAdminBusinessMutation['response']['updateAdminBusiness'];

type UseUpdateBusiness = {
  fetching: boolean;
  updateAdminBusiness: (
    variables: UseUpdateAdminBusinessMutation['variables'],
  ) => Promise<AdminBusiness | void>;
};

const NOTIFICATION_ID = 'updateAdminBusiness';

export const useUpdateAdminBusiness = (): UseUpdateBusiness => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.adminBusinessId}`,
    loadingMessage: t('Updating admin business'),
    errorMessage: variables =>
      t('Error updating admin business ID [{adminBusinessId}]', {
        adminBusinessId: variables.adminBusinessId,
      }),
    commonErrorPath: 'updateAdminBusiness',
    select: data => data.updateAdminBusiness,
    successToast: { description: t('Admin Business Updated') },
  });

  return {
    fetching,
    updateAdminBusiness: execute,
  };
};
