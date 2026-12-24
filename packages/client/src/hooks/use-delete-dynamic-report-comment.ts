import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteDynamicReportCommentMutation } from '../relay/__generated__/UseDeleteDynamicReportCommentMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteDynamicReportCommentMutation> = graphql`
  mutation UseDeleteDynamicReportCommentMutation($id: UUID!) {
    deleteDynamicReportComment(id: $id) {
      id
      deletedAt
    }
  }
`;

type DeleteDynamicReportComment =
  UseDeleteDynamicReportCommentMutation['response']['deleteDynamicReportComment'];

type UseDeleteDynamicReportComment = {
  fetching: boolean;
  deleteDynamicReportComment: (
    variables: UseDeleteDynamicReportCommentMutation['variables'],
  ) => Promise<DeleteDynamicReportComment | void>;
};

const NOTIFICATION_ID = 'deleteDynamicReportComment';

export const useDeleteDynamicReportComment = (): UseDeleteDynamicReportComment => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.id}`,
    loadingMessage: t('Deleting comment'),
    errorMessage: t('Error deleting comment'),
    errorDescription: error =>
      error instanceof Error ? error.message : t('Error deleting comment'),
    select: data => data.deleteDynamicReportComment,
    successToast: { description: t('Comment deleted') },
  });

  return {
    fetching,
    deleteDynamicReportComment: execute,
  };
};
