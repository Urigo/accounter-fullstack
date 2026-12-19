import {
  GenerateBalanceChargeDocument,
  type GenerateBalanceChargeMutation,
  type GenerateBalanceChargeMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation GenerateBalanceCharge(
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
    variables: GenerateBalanceChargeMutationVariables,
  ) => Promise<GenerateBalanceChargeMutation['generateBalanceCharge'] | void>;
};

const NOTIFICATION_ID = 'generateBalanceCharge';

export const useGenerateBalanceCharge = (): UseGenerateBalanceCharge => {
  // TODO: add authentication
  // TODO: add local data update method after insert

  const { fetching, execute } = useApiMutation({
    document: GenerateBalanceChargeDocument,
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
