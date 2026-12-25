import { graphql } from 'react-relay';
import { AnnualAuditStepStatus } from '../gql/schema-types.js';
import { t } from '../i18n/index.js';
import type { UseSetAnnualAuditStepStatusMutation } from '../relay/__generated__/UseSetAnnualAuditStepStatusMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { fileStepStatus } from './file-step-status.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetAnnualAuditStepStatusMutation> = graphql`
  mutation UseSetAnnualAuditStepStatusMutation($input: SetAnnualAuditStepStatusInput!) {
    setAnnualAuditStepStatus(input: $input) {
      id
      ownerId
      year
      stepId
      status
      notes
      evidence
      updatedAt
      completedAt
    }
  }
`;

type UseSetAnnualAuditStepStatus = {
  fetching: boolean;
  setStepStatus: (
    variables: UseSetAnnualAuditStepStatusMutation['variables'],
  ) => Promise<UseSetAnnualAuditStepStatusMutation['response']['setAnnualAuditStepStatus'] | void>;
};

const NOTIFICATION_ID = 'setAnnualAuditStepStatus';

const isCompleting = (variables: UseSetAnnualAuditStepStatusMutation['variables']) =>
  variables.input.status === AnnualAuditStepStatus.Completed;

export const useSetAnnualAuditStepStatus = (): UseSetAnnualAuditStepStatus => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: ({ input }) =>
      `${NOTIFICATION_ID}-${input.ownerId}-${input.year}-${input.stepId}`,
    loadingMessage: variables =>
      isCompleting(variables) ? t('Marking as done...') : t('Updating step status...'),
    errorMessage: ({ input }) => t('Error updating step {stepId} status', { stepId: input.stepId }),
    select: data => data.setAnnualAuditStepStatus,
    updater: ({ input }) => fileStepStatus('setAnnualAuditStepStatus', input),
    successToast: (_result, variables) => ({
      title: isCompleting(variables) ? t('Step marked as done') : t('Step status updated'),
    }),
    // This flow keeps sonner's default toast lifetime rather than the app-wide long-lived one.
    errorToast: { duration: undefined, closeButton: undefined },
  });

  return { fetching, setStepStatus: execute };
};
