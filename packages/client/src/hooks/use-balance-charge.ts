import { graphql } from 'react-relay';
import type { InsertMiscExpenseInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseBalanceChargeMutation } from '../relay/__generated__/UseBalanceChargeMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

export type BalanceChargeVariables = {
  description: string;
  balanceRecords: InsertMiscExpenseInput[];
};

const mutation: MutationNode<WithVariables<UseBalanceChargeMutation, BalanceChargeVariables>> =
  graphql`
    mutation UseBalanceChargeMutation(
      $description: String!
      $balanceRecords: [InsertMiscExpenseInput!]!
    ) {
      generateBalanceCharge(description: $description, balanceRecords: $balanceRecords) {
        id
      }
    }
  `;

type UseGenerateBalanceCharge = {
  fetching: boolean;
  generateBalanceCharge: (
    variables: BalanceChargeVariables,
  ) => Promise<UseBalanceChargeMutation['response']['generateBalanceCharge'] | void>;
};

const NOTIFICATION_ID = 'generateBalanceCharge';

export const useGenerateBalanceCharge = (): UseGenerateBalanceCharge => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Generating balance charge'),
    errorMessage: t('Error generating charge'),
    select: data => data.generateBalanceCharge,
    successToast: { description: t('Balance charge was created') },
  });

  return {
    fetching,
    generateBalanceCharge: execute,
  };
};
