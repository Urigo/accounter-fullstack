import {
  InsertDynamicReportTemplateDocument,
  type InsertDynamicReportTemplateMutation,
  type InsertDynamicReportTemplateMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation InsertDynamicReportTemplate(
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
  InsertDynamicReportTemplateMutation['insertDynamicReportTemplate'];

type UseInsertDynamicReportTemplate = {
  fetching: boolean;
  insertDynamicReportTemplate: (
    variables: InsertDynamicReportTemplateMutationVariables,
  ) => Promise<InsertDynamicReportTemplate | void>;
};

const NOTIFICATION_ID = 'insertDynamicReportTemplate';

export const useInsertDynamicReportTemplate = (): UseInsertDynamicReportTemplate => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    document: InsertDynamicReportTemplateDocument,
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
