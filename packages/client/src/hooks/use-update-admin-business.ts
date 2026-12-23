import {
  UpdateAdminBusinessDocument,
  type UpdateAdminBusinessMutation,
  type UpdateAdminBusinessMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateAdminBusiness($adminBusinessId: UUID!, $fields: UpdateAdminBusinessInput!) {
    updateAdminBusiness(businessId: $adminBusinessId, fields: $fields) {
      id
      taxAssessingOffice
      taxRepresentativeName
      taxRepresentativeLicense
      vcInvestmentYear
    }
  }
`;

type AdminBusiness = UpdateAdminBusinessMutation['updateAdminBusiness'];

type UseUpdateBusiness = {
  fetching: boolean;
  updateAdminBusiness: (
    variables: UpdateAdminBusinessMutationVariables,
  ) => Promise<AdminBusiness | void>;
};

const NOTIFICATION_ID = 'updateAdminBusiness';

export const useUpdateAdminBusiness = (): UseUpdateBusiness => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    document: UpdateAdminBusinessDocument,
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
