import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetTransferBeneficiaryBusinessMutation } from '../relay/__generated__/UseSetTransferBeneficiaryBusinessMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetTransferBeneficiaryBusinessMutation> = graphql`
  mutation UseSetTransferBeneficiaryBusinessMutation($id: UUID!, $businessId: UUID) {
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
  UseSetTransferBeneficiaryBusinessMutation['response']['setBankTransferBeneficiaryBusiness'];

type UseSetTransferBeneficiaryBusiness = {
  fetching: boolean;
  setTransferBeneficiaryBusiness: (
    variables: UseSetTransferBeneficiaryBusinessMutation['variables'],
  ) => Promise<UpdatedBeneficiary | void>;
};

const NOTIFICATION_ID = 'setTransferBeneficiaryBusiness';

/** Sets (or, with a null `businessId`, clears) the business a saved transfer beneficiary is. */
export const useSetTransferBeneficiaryBusiness = (): UseSetTransferBeneficiaryBusiness => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
