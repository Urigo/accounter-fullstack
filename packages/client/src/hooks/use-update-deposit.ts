import { useCallback } from 'react';
import { graphql } from 'react-relay';
import type { TimelessDateString } from '@/helpers/index.js';
import { t } from '../i18n/index.js';
import type { UseUpdateDepositMutation } from '../relay/__generated__/UseUpdateDepositMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateDepositMutation> = graphql`
  mutation UseUpdateDepositMutation(
    $id: UUID!
    $name: String
    $openDate: TimelessDate
    $closeDate: TimelessDate
  ) {
    updateDeposit(id: $id, name: $name, openDate: $openDate, closeDate: $closeDate) {
      id
      name
      openDate
      closeDate
      isOpen
    }
  }
`;

type UpdateDepositVars = {
  id: string;
  name?: string;
  openDate?: TimelessDateString;
  closeDate?: TimelessDateString | null;
};

type UseUpdateDeposit = {
  updating: boolean;
  updateDeposit: (variables: UpdateDepositVars) => Promise<boolean>;
};

const NOTIFICATION_ID = 'updateDeposit';

export const useUpdateDeposit = (): UseUpdateDeposit => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.id}`,
    loadingMessage: t('Updating deposit…'),
    errorMessage: t('Error updating deposit'),
    select: () => true,
    successToast: { title: t('Deposit updated') },
  });

  const updateDeposit = useCallback(
    async (variables: UpdateDepositVars) => (await execute(variables)) ?? false,
    [execute],
  );

  return { updating: fetching, updateDeposit };
};
