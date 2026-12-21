import { useCallback } from 'react';
import {
  ClearSecurityExecutionEventDateDocument,
  SetSecurityExecutionEventDateDocument,
  type ClearSecurityExecutionEventDateMutation,
  type ClearSecurityExecutionEventDateMutationVariables,
  type SetSecurityExecutionEventDateMutation,
  type SetSecurityExecutionEventDateMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetSecurityExecutionEventDate(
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

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation ClearSecurityExecutionEventDate($executionId: UUID!) {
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
  SetSecurityExecutionEventDateMutation['setSecurityExecutionEventDate'];

const APPLY_HINT =
  'Regenerate the ledger of the charge that books it, and of later sales of its units, to apply it.';

type UseSecurityExecutionEventDate = {
  fetching: boolean;
  setEventDate: (
    variables: SetSecurityExecutionEventDateMutationVariables,
  ) => Promise<SecurityEventDateResult | void>;
  clearEventDate: (
    variables: ClearSecurityExecutionEventDateMutationVariables,
  ) => Promise<ClearSecurityExecutionEventDateMutation['clearSecurityExecutionEventDate'] | void>;
};

/** Sets or removes the corrected event date of a securities execution. */
export const useSecurityExecutionEventDate = (): UseSecurityExecutionEventDate => {
  const { fetching: setting, execute: executeSet } = useApiMutation({
    document: SetSecurityExecutionEventDateDocument,
    notificationId: variables => `setSecurityExecutionEventDate-${variables.executionId}`,
    loadingMessage: 'Saving the event date',
    errorMessage: () => 'Error saving the event date',
    select: data => data.setSecurityExecutionEventDate,
    successToast: { description: `Event date saved. ${APPLY_HINT}` },
  });
  const { fetching: clearing, execute: executeClear } = useApiMutation({
    document: ClearSecurityExecutionEventDateDocument,
    notificationId: variables => `clearSecurityExecutionEventDate-${variables.executionId}`,
    loadingMessage: 'Removing the corrected event date',
    errorMessage: () => 'Error removing the corrected event date',
    select: data => data.clearSecurityExecutionEventDate,
    successToast: { description: `Corrected event date removed. ${APPLY_HINT}` },
  });

  const setEventDate = useCallback(
    (variables: SetSecurityExecutionEventDateMutationVariables) => executeSet(variables),
    [executeSet],
  );
  const clearEventDate = useCallback(
    (variables: ClearSecurityExecutionEventDateMutationVariables) => executeClear(variables),
    [executeClear],
  );

  return { fetching: setting || clearing, setEventDate, clearEventDate };
};
