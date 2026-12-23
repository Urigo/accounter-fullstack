import {
  EditDynamicReportCommentDocument,
  type EditDynamicReportCommentMutation,
  type EditDynamicReportCommentMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation EditDynamicReportComment($id: UUID!, $content: String!) {
    editDynamicReportComment(id: $id, content: $content) {
      id
      content
      editedAt
    }
  }
`;

type EditDynamicReportComment = EditDynamicReportCommentMutation['editDynamicReportComment'];

type UseEditDynamicReportComment = {
  fetching: boolean;
  editDynamicReportComment: (
    variables: EditDynamicReportCommentMutationVariables,
  ) => Promise<EditDynamicReportComment | void>;
};

const NOTIFICATION_ID = 'editDynamicReportComment';

export const useEditDynamicReportComment = (): UseEditDynamicReportComment => {
  const { fetching, execute } = useApiMutation({
    document: EditDynamicReportCommentDocument,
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
