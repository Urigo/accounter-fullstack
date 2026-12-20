import {
  SetAnnualAuditTaxPayableNoteDocument,
  type SetAnnualAuditTaxPayableNoteMutation,
  type SetAnnualAuditTaxPayableNoteMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetAnnualAuditTaxPayableNote($input: SetAnnualAuditTaxPayableNoteInput!) {
    setAnnualAuditTaxPayableNote(input: $input) {
      id
      stepId
      evidence
    }
  }
`;

type UseSetAnnualAuditTaxPayableNote = {
  fetching: boolean;
  setTaxPayableNote: (
    variables: SetAnnualAuditTaxPayableNoteMutationVariables,
  ) => Promise<SetAnnualAuditTaxPayableNoteMutation['setAnnualAuditTaxPayableNote'] | void>;
};

export const useSetAnnualAuditTaxPayableNote = (): UseSetAnnualAuditTaxPayableNote => {
  const { fetching, execute } = useApiMutation({
    document: SetAnnualAuditTaxPayableNoteDocument,
    notificationId: ({ input }) => `setAnnualAuditTaxPayableNote-${input.chargeId}`,
    loadingMessage: 'Saving note...',
    errorMessage: 'Error saving the note',
    select: data => data.setAnnualAuditTaxPayableNote,
    successToast: (_result, { input }) => ({
      title: input.note?.trim() ? 'Note saved' : 'Note removed',
    }),
  });

  return { fetching, setTaxPayableNote: execute };
};
