import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';
import type { UseRegenerateLedgerRecordsMutation } from '../relay/__generated__/UseRegenerateLedgerRecordsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRegenerateLedgerRecordsMutation> = graphql`
  mutation UseRegenerateLedgerRecordsMutation($chargeIds: [UUID!]!) {
    regenerateLedgerRecords(chargeIds: $chargeIds) {
      __typename
      ... on Ledger {
        records {
          id
        }
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type RegenerateResult =
  UseRegenerateLedgerRecordsMutation['response']['regenerateLedgerRecords'][number];

type UseRegenerateLedgerRecords = {
  fetching: boolean;
  /**
   * Regenerate ledger records for the given charges. The single regenerate button passes a
   * one-element array; the batch action passes every selected charge. Each charge is regenerated
   * independently server-side, so partial failures are reported without failing the rest.
   */
  regenerateLedgerRecords: (chargeIds: string[]) => Promise<readonly RegenerateResult[] | void>;
};

const NOTIFICATION_ID = 'regenerateLedgerRecords';

const MESSAGE = t('Error regenerating ledger');

const failuresIn = (results: readonly RegenerateResult[]) =>
  results.filter(result => result.__typename === 'CommonError');

export const useRegenerateLedgerRecords = (): UseRegenerateLedgerRecords => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    // Keep the toast id short and stable: per-charge for a single regenerate (so it dedupes with
    // that charge's own toast), a fixed id for a batch (joining every UUID could grow unbounded).
    notificationId: ({ chargeIds }) =>
      chargeIds.length > 1 ? `${NOTIFICATION_ID}-batch` : `${NOTIFICATION_ID}-${chargeIds[0]}`,
    loadingMessage: ({ chargeIds }) =>
      chargeIds.length > 1
        ? t('Regenerating Ledger for {count} charges', { count: chargeIds.length })
        : t('Regenerating Ledger'),
    errorMessage: MESSAGE,
    select: data => {
      const results = data.regenerateLedgerRecords;
      const failures = failuresIn(results);

      // Every charge failed — surface the combined message via the error branch.
      if (failures.length > 0 && failures.length === results.length) {
        throw new Error(failures.map(failure => serverText(failure.message)).join('\n'));
      }

      return results;
    },
    successToast: (results, variables) => {
      const failures = failuresIn(results);
      if (failures.length > 0) {
        return {
          variant: 'warning',
          title: t('Partial success'),
          description: t('{done}/{total} charges regenerated. {failed} failed.', {
            done: results.length - failures.length,
            total: results.length,
            failed: failures.length,
          }),
          duration: 100_000,
          closeButton: true,
        };
      }
      return {
        description:
          variables.chargeIds.length > 1
            ? t('Ledger records were regenerated for {count} charges', { count: results.length })
            : t('Ledger records were regenerated'),
      };
    },
    errorDescription: e => (e instanceof Error ? e.message : MESSAGE),
  });

  const regenerateLedgerRecords = useCallback(
    (chargeIds: string[]) => execute({ chargeIds }),
    [execute],
  );

  return {
    fetching,
    regenerateLedgerRecords,
  };
};
