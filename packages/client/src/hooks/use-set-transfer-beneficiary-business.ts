import {
  SetTransferBeneficiaryBusinessDocument,
  type SetTransferBeneficiaryBusinessMutation,
  type SetTransferBeneficiaryBusinessMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
    loadingMessage: 'Saving beneficiary business',
    errorMessage: variables => `Error setting the business of beneficiary ID [${variables.id}]`,
    select: data => data.setBankTransferBeneficiaryBusiness,
    successToast: beneficiary => ({
      description: beneficiary.business
        ? `Later transfers to this beneficiary go to ${beneficiary.business.name}`
        : 'Business cleared',
    }),
  });

  return {
    fetching,
    setTransferBeneficiaryBusiness: execute,
  };
};
