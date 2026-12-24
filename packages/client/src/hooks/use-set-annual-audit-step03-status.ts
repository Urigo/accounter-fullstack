import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetAnnualAuditStep03StatusMutation } from '../relay/__generated__/UseSetAnnualAuditStep03StatusMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetAnnualAuditStep03StatusMutation> = graphql`
  mutation UseSetAnnualAuditStep03StatusMutation($input: SetAnnualAuditStep03StatusInput!) {
    setAnnualAuditStep03Status(input: $input) {
      id
      ownerId
      year
      stepId
      status
      notes
      updatedAt
      completedAt
    }
  }
`;

type UseSetAnnualAuditStep03Status = {
  fetching: boolean;
  setStep03Status: (
    variables: UseSetAnnualAuditStep03StatusMutation['variables'],
  ) => Promise<
    UseSetAnnualAuditStep03StatusMutation['response']['setAnnualAuditStep03Status'] | void
  >;
};

const NOTIFICATION_ID = 'setAnnualAuditStep03Status';

export const useSetAnnualAuditStep03Status = (): UseSetAnnualAuditStep03Status => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: ({ input }) => `${NOTIFICATION_ID}-${input.ownerId}-${input.year}`,
    loadingMessage: t('Saving approval...'),
    errorMessage: t('Error saving opening balance approval'),
    select: data => data.setAnnualAuditStep03Status,
    successToast: { title: t('Saved'), description: t('Opening balance approval updated') },
    // This flow keeps sonner's default toast lifetime rather than the app-wide long-lived one.
    errorToast: { duration: undefined, closeButton: undefined },
  });

  return { fetching, setStep03Status: execute };
};
