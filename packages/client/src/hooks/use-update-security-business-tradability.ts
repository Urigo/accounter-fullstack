import {
  UpdateSecurityBusinessTradabilityDocument,
  type UpdateSecurityBusinessTradabilityMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateSecurityBusinessTradability($businessId: UUID!, $isTradable: Boolean!) {
    updateSecurityBusinessTradability(businessId: $businessId, isTradable: $isTradable) {
      id
      isTradable
    }
  }
`;

type UseUpdateSecurityBusinessTradability = {
  fetching: boolean;
  updateSecurityBusinessTradability: (
    variables: UpdateSecurityBusinessTradabilityMutationVariables,
  ) => Promise<boolean | void>;
};

const NOTIFICATION_ID = 'updateSecurityBusinessTradability';

export const useUpdateSecurityBusinessTradability = (): UseUpdateSecurityBusinessTradability => {
  const { fetching, execute } = useApiMutation({
    document: UpdateSecurityBusinessTradabilityDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}`,
    loadingMessage: t('Updating security group'),
    errorMessage: t('Error updating security group'),
    select: data => data.updateSecurityBusinessTradability.isTradable,
    successToast: {
      description: t(
        "Security group updated. Regenerate the ledger of its charges to book it under the group's tax category.",
      ),
    },
  });

  return {
    fetching,
    updateSecurityBusinessTradability: execute,
  };
};
