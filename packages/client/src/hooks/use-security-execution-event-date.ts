import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSecurityExecutionEventDateClearSecurityExecutionEventDateMutation } from '../relay/__generated__/UseSecurityExecutionEventDateClearSecurityExecutionEventDateMutation.graphql.js';
import type { UseSecurityExecutionEventDateSetSecurityExecutionEventDateMutation } from '../relay/__generated__/UseSecurityExecutionEventDateSetSecurityExecutionEventDateMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const setSecurityExecutionEventDateMutation: MutationNode<UseSecurityExecutionEventDateSetSecurityExecutionEventDateMutation> = graphql`
  mutation UseSecurityExecutionEventDateSetSecurityExecutionEventDateMutation(
    $executionId: UUID!
    $eventDate: TimelessDate!
    $note: String!
  ) {
    setSecurityExecutionEventDate(executionId: $executionId, eventDate: $eventDate, note: $note) {
      id
      date
      source
      note
      isLocked
    }
  }
`;

const clearSecurityExecutionEventDateMutation: MutationNode<UseSecurityExecutionEventDateClearSecurityExecutionEventDateMutation> = graphql`
  mutation UseSecurityExecutionEventDateClearSecurityExecutionEventDateMutation(
    $executionId: UUID!
  ) {
    clearSecurityExecutionEventDate(executionId: $executionId) {
      id
      date
      source
      note
      isLocked
    }
  }
`;

export type SecurityEventDateResult =
  UseSecurityExecutionEventDateSetSecurityExecutionEventDateMutation['response']['setSecurityExecutionEventDate'];

const APPLY_HINT = t(
  'Regenerate the ledger of the charge that books it, and of later sales of its units, to apply it.',
);

type UseSecurityExecutionEventDate = {
  fetching: boolean;
  setEventDate: (
    variables: UseSecurityExecutionEventDateSetSecurityExecutionEventDateMutation['variables'],
  ) => Promise<SecurityEventDateResult | void>;
  clearEventDate: (
    variables: UseSecurityExecutionEventDateClearSecurityExecutionEventDateMutation['variables'],
  ) => Promise<
    | UseSecurityExecutionEventDateClearSecurityExecutionEventDateMutation['response']['clearSecurityExecutionEventDate']
    | void
  >;
};

/** Sets or removes the corrected event date of a securities execution. */
export const useSecurityExecutionEventDate = (): UseSecurityExecutionEventDate => {
  const { fetching: setting, execute: executeSet } = useApiMutation({
    mutation: setSecurityExecutionEventDateMutation,
    notificationId: variables => `setSecurityExecutionEventDate-${variables.executionId}`,
    loadingMessage: t('Saving the event date'),
    errorMessage: () => t('Error saving the event date'),
    select: data => data.setSecurityExecutionEventDate,
    successToast: { description: `${t('Event date saved.')} ${APPLY_HINT}` },
  });
  const { fetching: clearing, execute: executeClear } = useApiMutation({
    mutation: clearSecurityExecutionEventDateMutation,
    notificationId: variables => `clearSecurityExecutionEventDate-${variables.executionId}`,
    loadingMessage: t('Removing the corrected event date'),
    errorMessage: () => t('Error removing the corrected event date'),
    select: data => data.clearSecurityExecutionEventDate,
    successToast: { description: `${t('Corrected event date removed.')} ${APPLY_HINT}` },
  });

  const setEventDate = useCallback(
    (variables: UseSecurityExecutionEventDateSetSecurityExecutionEventDateMutation['variables']) =>
      executeSet(variables),
    [executeSet],
  );
  const clearEventDate = useCallback(
    (
      variables: UseSecurityExecutionEventDateClearSecurityExecutionEventDateMutation['variables'],
    ) => executeClear(variables),
    [executeClear],
  );

  return { fetching: setting || clearing, setEventDate, clearEventDate };
};
