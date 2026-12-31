import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateDynamicReportTemplateNameMutation } from '../relay/__generated__/UseUpdateDynamicReportTemplateNameMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateDynamicReportTemplateNameMutation> = graphql`
  mutation UseUpdateDynamicReportTemplateNameMutation($name: String!, $newName: String!) {
    updateDynamicReportTemplateName(name: $name, newName: $newName) {
      id
      name
    }
  }
`;

type UpdateDynamicReportTemplateName =
  UseUpdateDynamicReportTemplateNameMutation['response']['updateDynamicReportTemplateName'];

type UseUpdateDynamicReportTemplateName = {
  fetching: boolean;
  updateDynamicReportTemplateName: (
    variables: UseUpdateDynamicReportTemplateNameMutation['variables'],
  ) => Promise<UpdateDynamicReportTemplateName | void>;
};

const NOTIFICATION_ID = 'updateDynamicReportTemplateName';

export const useUpdateDynamicReportTemplateName = (): UseUpdateDynamicReportTemplateName => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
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
