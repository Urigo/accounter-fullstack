import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseDeleteDynamicReportTemplateMutation } from '../relay/__generated__/UseDeleteDynamicReportTemplateMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteDynamicReportTemplateMutation> = graphql`
  mutation UseDeleteDynamicReportTemplateMutation($name: String!) {
    deleteDynamicReportTemplate(name: $name)
  }
`;

type DeleteDynamicReportTemplate =
  UseDeleteDynamicReportTemplateMutation['response']['deleteDynamicReportTemplate'];

type UseDeleteDynamicReportTemplate = {
  fetching: boolean;
  deleteDynamicReportTemplate: (
    variables: UseDeleteDynamicReportTemplateMutation['variables'],
  ) => Promise<DeleteDynamicReportTemplate | void>;
};

const NOTIFICATION_ID = 'deleteDynamicReportTemplate';

export const useDeleteDynamicReportTemplate = (): UseDeleteDynamicReportTemplate => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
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
