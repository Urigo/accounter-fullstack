import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateFinancialAccountMutation } from '../relay/__generated__/UseUpdateFinancialAccountMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateFinancialAccountMutation> = graphql`
  mutation UseUpdateFinancialAccountMutation(
    $financialAccountId: UUID!
    $fields: UpdateFinancialAccountInput!
  ) {
    updateFinancialAccount(id: $financialAccountId, fields: $fields) {
      id
    }
  }
`;

type FinancialAccount = UseUpdateFinancialAccountMutation['response']['updateFinancialAccount'];

type UseUpdateFinancialAccount = {
  updating: boolean;
  updateFinancialAccount: (
    variables: UseUpdateFinancialAccountMutation['variables'],
  ) => Promise<FinancialAccount | void>;
};

const NOTIFICATION_ID = 'updateFinancialAccount';

export const useUpdateFinancialAccount = (): UseUpdateFinancialAccount => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.financialAccountId}`,
    loadingMessage: t('Updating financial account'),
    errorMessage: variables =>
      t('Error updating financial account ID [{financialAccountId}]', {
        financialAccountId: variables.financialAccountId,
      }),
    commonErrorPath: 'updateFinancialAccount',
    select: data => data.updateFinancialAccount,
    successToast: { description: t('Financial account updated') },
  });

  return {
    updating: fetching,
    updateFinancialAccount: execute,
  };
};
