import { useCallback } from 'react';
import { graphql } from 'react-relay';
import type { RegenerateLedgerMutation } from '../__generated__/RegenerateLedgerMutation.graphql.js';
import type { useRegenerateLedgerRecords } from '../../hooks/use-regenerate-ledger-records.js';
import { t } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import { useRelayApiMutation } from './use-relay-api-mutation.js';

const mutation = graphql`
  mutation RegenerateLedgerMutation($chargeIds: [UUID!]!) {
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

type Results = RegenerateLedgerMutation['response']['regenerateLedgerRecords'];
type Hook = ReturnType<typeof useRegenerateLedgerRecords>;

const MESSAGE = t('Error regenerating ledger');

const failuresIn = (results: Results) =>
  results.flatMap(result => (result.__typename === 'CommonError' ? [result] : []));

/**
 * `useRegenerateLedgerRecords` through Relay. The rows of the charges read their charge again
 * afterwards (`onChange`): the ledger verdict a row shows is a deferred field.
 */
export const useRegenerateLedgerRecordsRelay: typeof useRegenerateLedgerRecords = () => {
  const { fetching, execute } = useRelayApiMutation<RegenerateLedgerMutation, undefined, Results>({
    mutation,
    notificationId: variables =>
      variables.chargeIds.length > 1
        ? 'regenerateLedgerRecords-batch'
        : `regenerateLedgerRecords-${variables.chargeIds[0]}`,
    loadingMessage: variables =>
      variables.chargeIds.length > 1
        ? t('Regenerating Ledger for {count} charges', { count: variables.chargeIds.length })
        : t('Regenerating Ledger'),
    errorMessage: MESSAGE,
    select: data => {
      const results = data.regenerateLedgerRecords;
      const failures = failuresIn(results);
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
    regenerateLedgerRecords: regenerateLedgerRecords as unknown as Hook['regenerateLedgerRecords'],
  };
};
