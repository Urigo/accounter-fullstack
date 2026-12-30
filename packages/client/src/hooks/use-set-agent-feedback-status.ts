import { graphql } from 'react-relay';
import { AgentFeedbackStatus } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import type { UseSetAgentFeedbackStatusMutation } from '../relay/__generated__/UseSetAgentFeedbackStatusMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { notifyAgentFeedbackChanged } from './use-agent-feedback.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetAgentFeedbackStatusMutation> = graphql`
  mutation UseSetAgentFeedbackStatusMutation($id: UUID!, $status: AgentFeedbackStatus!) {
    setAgentFeedbackStatus(id: $id, status: $status) {
      id
      status
    }
  }
`;

type UpdatedFeedback = UseSetAgentFeedbackStatusMutation['response']['setAgentFeedbackStatus'];

type UseSetAgentFeedbackStatus = {
  fetching: boolean;
  setAgentFeedbackStatus: (feedback: {
    id: string;
    businessId: string;
    status: AgentFeedbackStatus;
  }) => Promise<UpdatedFeedback | void>;
};

const STATUS_LABELS: Record<AgentFeedbackStatus, string> = {
  [AgentFeedbackStatus.New]: t('new'),
  [AgentFeedbackStatus.Acknowledged]: t('acknowledged'),
  [AgentFeedbackStatus.Done]: t('done'),
  [AgentFeedbackStatus.Dismissed]: t('dismissed'),
};

/**
 * Sets the triage state of one piece of agent feedback. Super-admin only on the server.
 *
 * The server changes feedback only of the business the request writes to, so the call is sent to
 * the note's own business, whichever business the app is scoped to.
 */
export const useSetAgentFeedbackStatus = (): UseSetAgentFeedbackStatus => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `setAgentFeedbackStatus-${variables.id}`,
    loadingMessage: t('Updating feedback'),
    errorMessage: t('Could not update the feedback status'),
    errorDescription: error => (error instanceof Error ? error.message : String(error)),
    select: data => data.setAgentFeedbackStatus,
    successToast: result => ({
      description: t('Marked as {status}', { status: STATUS_LABELS[result.status] }),
    }),
    onSuccess: () => notifyAgentFeedbackChanged(),
  });

  return {
    fetching,
    setAgentFeedbackStatus: ({ id, businessId, status }) => execute({ id, status }, { businessId }),
  };
};
