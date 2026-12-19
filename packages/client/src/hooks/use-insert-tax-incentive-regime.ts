import {
  InsertTaxIncentiveRegimeDocument,
  type InsertTaxIncentiveRegimeMutation,
  type InsertTaxIncentiveRegimeMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation InsertTaxIncentiveRegime($ownerId: UUID, $input: TaxIncentiveRegimeInput!) {
    insertTaxIncentiveRegime(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

type UseInsertTaxIncentiveRegime = {
  fetching: boolean;
  insertTaxIncentiveRegime: (
    variables: InsertTaxIncentiveRegimeMutationVariables,
  ) => Promise<InsertTaxIncentiveRegimeMutation['insertTaxIncentiveRegime'] | void>;
};

export const useInsertTaxIncentiveRegime = (): UseInsertTaxIncentiveRegime => {
  const { fetching, execute } = useApiMutation({
    document: InsertTaxIncentiveRegimeDocument,
    notificationId: 'insertTaxIncentiveRegime',
    loadingMessage: t('Adding tax incentive regime'),
    errorMessage: t('Error adding the tax incentive regime'),
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error adding the tax incentive regime'),
    // a repeat with identical variables would add the same regime twice
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    select: data => data.insertTaxIncentiveRegime,
    successToast: { description: t('Tax incentive regime was added') },
  });

  return { fetching, insertTaxIncentiveRegime: execute };
};
