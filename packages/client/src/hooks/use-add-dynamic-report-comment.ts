import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAddDynamicReportCommentMutation } from '../relay/__generated__/UseAddDynamicReportCommentMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddDynamicReportCommentMutation> = graphql`
  mutation UseAddDynamicReportCommentMutation($input: AddDynamicReportCommentInput!) {
    addDynamicReportComment(input: $input) {
      id
      nodeId
      resolvedAt
    }
  }
`;

type AddDynamicReportComment =
  UseAddDynamicReportCommentMutation['response']['addDynamicReportComment'];

type UseAddDynamicReportComment = {
  fetching: boolean;
  addDynamicReportComment: (
    variables: UseAddDynamicReportCommentMutation['variables'],
  ) => Promise<AddDynamicReportComment | void>;
};

const NOTIFICATION_ID = 'addDynamicReportComment';

export const useAddDynamicReportComment = (): UseAddDynamicReportComment => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.input.nodeId}`,
    loadingMessage: t('Posting comment'),
    errorMessage: t('Error posting comment'),
    // Surface the server's reason (e.g. "Template not found") rather than a generic line.
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error posting comment'),
    select: data => data.addDynamicReportComment,
    // A conversation shouldn't raise a toast per message: the message showing up is the feedback.
    successToast: false,
    // With no success toast to replace it, the loading toast would otherwise stay up for good.
    onSuccess: (_, variables) => toast.dismiss(`${NOTIFICATION_ID}-${variables.input.nodeId}`),
  });

  return {
    fetching,
    addDynamicReportComment: execute,
  };
};
