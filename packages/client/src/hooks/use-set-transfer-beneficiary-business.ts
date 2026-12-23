import {
  SetTransferBeneficiaryBusinessDocument,
  type SetTransferBeneficiaryBusinessMutation,
  type SetTransferBeneficiaryBusinessMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetTransferBeneficiaryBusiness($id: UUID!, $businessId: UUID) {
    setBankTransferBeneficiaryBusiness(id: $id, businessId: $businessId) {
      id
      business {
        id
        name
      }
    }
  }
`;

type UpdatedBeneficiary =
  SetTransferBeneficiaryBusinessMutation['setBankTransferBeneficiaryBusiness'];

type UseSetTransferBeneficiaryBusiness = {
  fetching: boolean;
  setTransferBeneficiaryBusiness: (
    variables: SetTransferBeneficiaryBusinessMutationVariables,
  ) => Promise<UpdatedBeneficiary | void>;
};

const NOTIFICATION_ID = 'setTransferBeneficiaryBusiness';

/** Sets (or, with a null `businessId`, clears) the business a saved transfer beneficiary is. */
export const useSetTransferBeneficiaryBusiness = (): UseSetTransferBeneficiaryBusiness => {
  const { fetching, execute } = useApiMutation({
    document: SetTransferBeneficiaryBusinessDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.id}`,
    loadingMessage: t('Saving beneficiary business'),
    errorMessage: variables =>
      t('Error setting the business of beneficiary ID [{id}]', { id: variables.id }),
    select: data => data.setBankTransferBeneficiaryBusiness,
    successToast: beneficiary => ({
      description: beneficiary.business
        ? t('Later transfers to this beneficiary go to {name}', { name: beneficiary.business.name })
        : t('Business cleared'),
    }),
  });

  return {
    fetching,
    setTransferBeneficiaryBusiness: execute,
  };
};
