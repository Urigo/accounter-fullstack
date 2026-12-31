import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteBusinessMutation } from '../relay/__generated__/UseDeleteBusinessMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteBusinessMutation> = graphql`
  mutation UseDeleteBusinessMutation($businessId: UUID!) {
    deleteBusiness(businessId: $businessId)
  }
`;

type UseDeleteBusiness = {
  fetching: boolean;
  deleteBusiness: (variables: UseDeleteBusinessMutation['variables']) => Promise<boolean>;
};

const NOTIFICATION_ID = 'deleteBusiness';

export const useDeleteBusiness = (): UseDeleteBusiness => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}`,
    loadingMessage: t('Deleting business'),
    errorMessage: variables =>
      t('Error deleting business ID [{businessId}]', { businessId: variables.businessId }),
    select: () => true,
    successToast: { description: t('Business deleted') },
  });

  const deleteBusiness = useCallback(
    async (variables: UseDeleteBusinessMutation['variables']) =>
      (await execute(variables)) ?? false,
    [execute],
  );

  return { fetching, deleteBusiness };
};
