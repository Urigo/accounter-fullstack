import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetAnnualAuditTaxPayableNoteMutation } from '../relay/__generated__/UseSetAnnualAuditTaxPayableNoteMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetAnnualAuditTaxPayableNoteMutation> = graphql`
  mutation UseSetAnnualAuditTaxPayableNoteMutation($input: SetAnnualAuditTaxPayableNoteInput!) {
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
    variables: UseSetAnnualAuditTaxPayableNoteMutation['variables'],
  ) => Promise<
    UseSetAnnualAuditTaxPayableNoteMutation['response']['setAnnualAuditTaxPayableNote'] | void
  >;
};

export const useSetAnnualAuditTaxPayableNote = (): UseSetAnnualAuditTaxPayableNote => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: ({ input }) => `setAnnualAuditTaxPayableNote-${input.chargeId}`,
    loadingMessage: t('Saving note...'),
    errorMessage: t('Error saving the note'),
    select: data => data.setAnnualAuditTaxPayableNote,
    successToast: (_result, { input }) => ({
      title: input.note?.trim() ? t('Note saved') : t('Note removed'),
    }),
  });

  return { fetching, setTaxPayableNote: execute };
};
