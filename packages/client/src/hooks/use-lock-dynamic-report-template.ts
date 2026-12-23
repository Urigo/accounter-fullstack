import {
  LockDynamicReportTemplateDocument,
  type LockDynamicReportTemplateMutation,
  type LockDynamicReportTemplateMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation LockDynamicReportTemplate($name: String!) {
    lockDynamicReportTemplate(name: $name) {
      id
      name
      isLocked
      updated
    }
  }
`;

type UseLockDynamicReportTemplate = {
  fetching: boolean;
  lockDynamicReportTemplate: (
    variables: LockDynamicReportTemplateMutationVariables,
  ) => Promise<LockDynamicReportTemplateMutation['lockDynamicReportTemplate'] | void>;
};

const NOTIFICATION_ID = 'lockDynamicReportTemplate';

export const useLockDynamicReportTemplate = (): UseLockDynamicReportTemplate => {
  const { fetching, execute } = useApiMutation({
    document: LockDynamicReportTemplateDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.name}`,
    loadingMessage: t('Locking report template...'),
    errorMessage: variables =>
      t('Error locking report template "{name}"', { name: variables.name }),
    select: data => data.lockDynamicReportTemplate,
    successToast: template => ({
      title: t('Locked'),
      description: t('Report template "{name}" is now locked', { name: template.name }),
    }),
  });

  return { fetching, lockDynamicReportTemplate: execute };
};
