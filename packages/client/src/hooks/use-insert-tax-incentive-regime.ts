import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInsertTaxIncentiveRegimeMutation } from '../relay/__generated__/UseInsertTaxIncentiveRegimeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertTaxIncentiveRegimeMutation> = graphql`
  mutation UseInsertTaxIncentiveRegimeMutation($ownerId: UUID, $input: TaxIncentiveRegimeInput!) {
    insertTaxIncentiveRegime(ownerId: $ownerId, input: $input) {
      id
    }
  }
`;

type UseInsertTaxIncentiveRegime = {
  fetching: boolean;
  insertTaxIncentiveRegime: (
    variables: UseInsertTaxIncentiveRegimeMutation['variables'],
  ) => Promise<UseInsertTaxIncentiveRegimeMutation['response']['insertTaxIncentiveRegime'] | void>;
};

export const useInsertTaxIncentiveRegime = (): UseInsertTaxIncentiveRegime => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
