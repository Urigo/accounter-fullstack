import {
  UpdateTaxIncentiveRegimeDocument,
  type UpdateTaxIncentiveRegimeMutation,
  type UpdateTaxIncentiveRegimeMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateTaxIncentiveRegime($ownerId: UUID, $id: UUID!, $input: TaxIncentiveRegimeInput!) {
    updateTaxIncentiveRegime(ownerId: $ownerId, id: $id, input: $input) {
      id
    }
  }
`;

type UseUpdateTaxIncentiveRegime = {
  fetching: boolean;
  updateTaxIncentiveRegime: (
    variables: UpdateTaxIncentiveRegimeMutationVariables,
  ) => Promise<UpdateTaxIncentiveRegimeMutation['updateTaxIncentiveRegime'] | void>;
};

export const useUpdateTaxIncentiveRegime = (): UseUpdateTaxIncentiveRegime => {
  const { fetching, execute } = useApiMutation({
    document: UpdateTaxIncentiveRegimeDocument,
    notificationId: 'updateTaxIncentiveRegime',
    loadingMessage: t('Saving tax incentive regime'),
    errorMessage: t('Error saving the tax incentive regime'),
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error saving the tax incentive regime'),
    select: data => data.updateTaxIncentiveRegime,
    successToast: { description: t('Tax incentive regime was saved') },
  });

  return { fetching, updateTaxIncentiveRegime: execute };
};
