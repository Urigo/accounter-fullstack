import {
  AgentFeedbackStatus,
  SetAgentFeedbackStatusDocument,
  type SetAgentFeedbackStatusMutation,
} from '../gql/graphql.js';
import { operationContextForBusiness } from '../providers/urql.js';
import { notifyAgentFeedbackChanged } from './use-agent-feedback.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetAgentFeedbackStatus($id: UUID!, $status: AgentFeedbackStatus!) {
    setAgentFeedbackStatus(id: $id, status: $status) {
      id
      status
    }
  }
`;

type UpdatedFeedback = SetAgentFeedbackStatusMutation['setAgentFeedbackStatus'];

type UseSetAgentFeedbackStatus = {
  fetching: boolean;
  setAgentFeedbackStatus: (feedback: {
    id: string;
    businessId: string;
    status: AgentFeedbackStatus;
  }) => Promise<UpdatedFeedback | void>;
};

const STATUS_LABELS: Record<AgentFeedbackStatus, string> = {
  [AgentFeedbackStatus.New]: 'new',
  [AgentFeedbackStatus.Acknowledged]: 'acknowledged',
  [AgentFeedbackStatus.Done]: 'done',
  [AgentFeedbackStatus.Dismissed]: 'dismissed',
};

/**
 * Sets the triage state of one piece of agent feedback. Super-admin only on the server.
 *
 * The server changes feedback only of the business the request writes to, so the call is sent to
 * the note's own business, whichever business the app is scoped to.
 */
export const useSetAgentFeedbackStatus = (): UseSetAgentFeedbackStatus => {
  const { fetching, execute } = useApiMutation({
    document: SetAgentFeedbackStatusDocument,
    notificationId: variables => `setAgentFeedbackStatus-${variables.id}`,
    loadingMessage: 'Updating feedback',
    errorMessage: 'Could not update the feedback status',
    errorDescription: error => (error instanceof Error ? error.message : String(error)),
    select: data => data.setAgentFeedbackStatus,
    successToast: result => ({ description: `Marked as ${STATUS_LABELS[result.status]}` }),
    onSuccess: () => notifyAgentFeedbackChanged(),
  });

  return {
    fetching,
    setAgentFeedbackStatus: ({ id, businessId, status }) =>
      execute({ id, status }, operationContextForBusiness(businessId)),
  };
};
