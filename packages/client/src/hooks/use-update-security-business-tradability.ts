import {
  UpdateSecurityBusinessTradabilityDocument,
  type UpdateSecurityBusinessTradabilityMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
    loadingMessage: 'Updating security tradability',
    errorMessage: 'Error updating security tradability',
    select: data => data.updateSecurityBusinessTradability.isTradable,
    successToast: {
      description:
        'Security tradability updated. Regenerate the ledger of its charges to book it to the other securities account.',
    },
  });

  return {
    fetching,
    updateSecurityBusinessTradability: execute,
  };
};
