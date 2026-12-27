import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateTaxPayableAccountsMutation } from '../relay/__generated__/UseUpdateTaxPayableAccountsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateTaxPayableAccountsMutation> = graphql`
  mutation UseUpdateTaxPayableAccountsMutation($ownerId: UUID!, $accountIds: [UUID!]!) {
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
    variables: UseUpdateTaxPayableAccountsMutation['variables'],
  ) => Promise<UseUpdateTaxPayableAccountsMutation['response']['updateAdminContext'] | void>;
};

export const useUpdateTaxPayableAccounts = (): UseUpdateTaxPayableAccounts => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'updateTaxPayableAccounts',
    loadingMessage: t('Saving tax payable accounts'),
    errorMessage: t('Error saving tax payable accounts'),
    select: data => data.updateAdminContext,
    successToast: { description: t('Tax payable accounts were saved') },
  });

  return { fetching, updateTaxPayableAccounts: execute };
};
