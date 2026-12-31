import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateDynamicReportTemplateMutation } from '../relay/__generated__/UseUpdateDynamicReportTemplateMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateDynamicReportTemplateMutation> = graphql`
  mutation UseUpdateDynamicReportTemplateMutation(
    $name: String!
    $template: String!
    $snapshot: DynamicReportSnapshotInput
  ) {
    updateDynamicReportTemplate(name: $name, template: $template, snapshot: $snapshot) {
      id
      name
    }
  }
`;

type UpdateDynamicReportTemplate =
  UseUpdateDynamicReportTemplateMutation['response']['updateDynamicReportTemplate'];

type UseUpdateDynamicReportTemplate = {
  fetching: boolean;
  updateDynamicReportTemplate: (
    variables: UseUpdateDynamicReportTemplateMutation['variables'],
  ) => Promise<UpdateDynamicReportTemplate | void>;
};

const NOTIFICATION_ID = 'updateDynamicReportTemplate';

export const useUpdateDynamicReportTemplate = (): UseUpdateDynamicReportTemplate => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.name}`,
    loadingMessage: t('Updating report template'),
    errorMessage: variables =>
      t('Error updating report template "{name}"', { name: variables.name }),
    select: data => data.updateDynamicReportTemplate,
    successToast: template => ({
      description: t('Report template "{name}" updated', { name: template.name }),
    }),
  });

  return {
    fetching,
    updateDynamicReportTemplate: execute,
  };
};
