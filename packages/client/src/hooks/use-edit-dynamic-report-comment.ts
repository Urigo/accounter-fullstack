import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseEditDynamicReportCommentMutation } from '../relay/__generated__/UseEditDynamicReportCommentMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseEditDynamicReportCommentMutation> = graphql`
  mutation UseEditDynamicReportCommentMutation($id: UUID!, $content: String!) {
    editDynamicReportComment(id: $id, content: $content) {
      id
      content
      editedAt
    }
  }
`;

type EditDynamicReportComment =
  UseEditDynamicReportCommentMutation['response']['editDynamicReportComment'];

type UseEditDynamicReportComment = {
  fetching: boolean;
  editDynamicReportComment: (
    variables: UseEditDynamicReportCommentMutation['variables'],
  ) => Promise<EditDynamicReportComment | void>;
};

const NOTIFICATION_ID = 'editDynamicReportComment';

export const useEditDynamicReportComment = (): UseEditDynamicReportComment => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.id}`,
    loadingMessage: t('Saving comment'),
    errorMessage: t('Error saving comment'),
    errorDescription: error => (error instanceof Error ? error.message : t('Error saving comment')),
    select: data => data.editDynamicReportComment,
    successToast: { description: t('Comment updated') },
  });

  return {
    fetching,
    editDynamicReportComment: execute,
  };
};
