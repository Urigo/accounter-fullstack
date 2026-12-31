import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateSecurityBusinessTradabilityMutation } from '../relay/__generated__/UseUpdateSecurityBusinessTradabilityMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateSecurityBusinessTradabilityMutation> = graphql`
  mutation UseUpdateSecurityBusinessTradabilityMutation($businessId: UUID!, $isTradable: Boolean!) {
    updateSecurityBusinessTradability(businessId: $businessId, isTradable: $isTradable) {
      id
      isTradable
    }
  }
`;

type UseUpdateSecurityBusinessTradability = {
  fetching: boolean;
  updateSecurityBusinessTradability: (
    variables: UseUpdateSecurityBusinessTradabilityMutation['variables'],
  ) => Promise<boolean | void>;
};

const NOTIFICATION_ID = 'updateSecurityBusinessTradability';

export const useUpdateSecurityBusinessTradability = (): UseUpdateSecurityBusinessTradability => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
