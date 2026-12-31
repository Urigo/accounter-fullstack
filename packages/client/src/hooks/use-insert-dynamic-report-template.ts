import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseInsertDynamicReportTemplateMutation } from '../relay/__generated__/UseInsertDynamicReportTemplateMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInsertDynamicReportTemplateMutation> = graphql`
  mutation UseInsertDynamicReportTemplateMutation(
    $name: String!
    $template: String!
    $snapshot: DynamicReportSnapshotInput
  ) {
    insertDynamicReportTemplate(name: $name, template: $template, snapshot: $snapshot) {
      id
      name
    }
  }
`;

type InsertDynamicReportTemplate =
  UseInsertDynamicReportTemplateMutation['response']['insertDynamicReportTemplate'];

type UseInsertDynamicReportTemplate = {
  fetching: boolean;
  insertDynamicReportTemplate: (
    variables: UseInsertDynamicReportTemplateMutation['variables'],
  ) => Promise<InsertDynamicReportTemplate | void>;
};

const NOTIFICATION_ID = 'insertDynamicReportTemplate';

export const useInsertDynamicReportTemplate = (): UseInsertDynamicReportTemplate => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.name}`,
    loadingMessage: t('Saving report template'),
    errorMessage: variables =>
      t('Error inserting report template "{name}"', { name: variables.name }),
    select: data => data.insertDynamicReportTemplate,
    successToast: template => ({
      description: t('Report template "{name}" saved', { name: template.name }),
    }),
  });

  return {
    fetching,
    insertDynamicReportTemplate: execute,
  };
};
