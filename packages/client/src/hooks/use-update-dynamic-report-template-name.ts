import {
  UpdateDynamicReportTemplateNameDocument,
  type UpdateDynamicReportTemplateNameMutation,
  type UpdateDynamicReportTemplateNameMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateDynamicReportTemplateName($name: String!, $newName: String!) {
    updateDynamicReportTemplateName(name: $name, newName: $newName) {
      id
      name
    }
  }
`;

type UpdateDynamicReportTemplateName =
  UpdateDynamicReportTemplateNameMutation['updateDynamicReportTemplateName'];

type UseUpdateDynamicReportTemplateName = {
  fetching: boolean;
  updateDynamicReportTemplateName: (
    variables: UpdateDynamicReportTemplateNameMutationVariables,
  ) => Promise<UpdateDynamicReportTemplateName | void>;
};

const NOTIFICATION_ID = 'updateDynamicReportTemplateName';

export const useUpdateDynamicReportTemplateName = (): UseUpdateDynamicReportTemplateName => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    document: UpdateDynamicReportTemplateNameDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.name}`,
    loadingMessage: t('Updating report template name'),
    errorMessage: variables =>
      t('Error updating report template "{name}" to "{newName}"', {
        name: variables.name,
        newName: variables.newName,
      }),
    select: data => data.updateDynamicReportTemplateName,
    successToast: template => ({
      description: t('Report template "{name}" updated', { name: template.name }),
    }),
  });

  return {
    fetching,
    updateDynamicReportTemplateName: execute,
  };
};
