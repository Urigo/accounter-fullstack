import {
  UpdateTaxPayableAccountsDocument,
  type UpdateTaxPayableAccountsMutation,
  type UpdateTaxPayableAccountsMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateTaxPayableAccounts($ownerId: UUID!, $accountIds: [UUID!]!) {
    updateAdminContext(context: { ownerId: $ownerId, taxPayableAccountIds: $accountIds }) {
      id
      taxPayableAccounts {
        id
        name
      }
    }
  }
`;

type UseUpdateTaxPayableAccounts = {
  fetching: boolean;
  updateTaxPayableAccounts: (
    variables: UpdateTaxPayableAccountsMutationVariables,
  ) => Promise<UpdateTaxPayableAccountsMutation['updateAdminContext'] | void>;
};

export const useUpdateTaxPayableAccounts = (): UseUpdateTaxPayableAccounts => {
  const { fetching, execute } = useApiMutation({
    document: UpdateTaxPayableAccountsDocument,
    notificationId: 'updateTaxPayableAccounts',
    loadingMessage: 'Saving tax payable accounts',
    errorMessage: 'Error saving tax payable accounts',
    select: data => data.updateAdminContext,
    successToast: { description: 'Tax payable accounts were saved' },
  });

  return { fetching, updateTaxPayableAccounts: execute };
};
