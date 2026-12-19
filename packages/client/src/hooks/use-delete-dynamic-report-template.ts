import {
  DeleteDynamicReportTemplateDocument,
  type DeleteDynamicReportTemplateMutation,
  type DeleteDynamicReportTemplateMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DeleteDynamicReportTemplate($name: String!) {
    deleteDynamicReportTemplate(name: $name)
  }
`;

type DeleteDynamicReportTemplate =
  DeleteDynamicReportTemplateMutation['deleteDynamicReportTemplate'];

type UseDeleteDynamicReportTemplate = {
  fetching: boolean;
  deleteDynamicReportTemplate: (
    variables: DeleteDynamicReportTemplateMutationVariables,
  ) => Promise<DeleteDynamicReportTemplate | void>;
};

const NOTIFICATION_ID = 'deleteDynamicReportTemplate';

export const useDeleteDynamicReportTemplate = (): UseDeleteDynamicReportTemplate => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    document: DeleteDynamicReportTemplateDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.name}`,
    loadingMessage: t('Deleting report template'),
    errorMessage: variables =>
      t('Error deleting report template "{name}"', { name: variables.name }),
    select: data => data.deleteDynamicReportTemplate,
    successToast: name => ({ description: t('Report template "{name}" deleted', { name }) }),
  });

  return {
    fetching,
    deleteDynamicReportTemplate: execute,
  };
};
