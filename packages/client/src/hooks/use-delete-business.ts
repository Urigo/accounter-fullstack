import { useCallback } from 'react';
import { DeleteBusinessDocument, type DeleteBusinessMutationVariables } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DeleteBusiness($businessId: UUID!) {
    deleteBusiness(businessId: $businessId)
  }
`;

type UseDeleteBusiness = {
  fetching: boolean;
  deleteBusiness: (variables: DeleteBusinessMutationVariables) => Promise<boolean>;
};

const NOTIFICATION_ID = 'deleteBusiness';

export const useDeleteBusiness = (): UseDeleteBusiness => {
  const { fetching, execute } = useApiMutation({
    document: DeleteBusinessDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}`,
    loadingMessage: t('Deleting business'),
    errorMessage: variables =>
      t('Error deleting business ID [{businessId}]', { businessId: variables.businessId }),
    select: () => true,
    successToast: { description: t('Business deleted') },
  });

  const deleteBusiness = useCallback(
    async (variables: DeleteBusinessMutationVariables) => (await execute(variables)) ?? false,
    [execute],
  );

  return { fetching, deleteBusiness };
};
