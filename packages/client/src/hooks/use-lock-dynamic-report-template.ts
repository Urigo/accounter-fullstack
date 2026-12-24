import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseLockDynamicReportTemplateMutation } from '../relay/__generated__/UseLockDynamicReportTemplateMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseLockDynamicReportTemplateMutation> = graphql`
  mutation UseLockDynamicReportTemplateMutation($name: String!) {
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
    variables: UseLockDynamicReportTemplateMutation['variables'],
  ) => Promise<
    UseLockDynamicReportTemplateMutation['response']['lockDynamicReportTemplate'] | void
  >;
};

const NOTIFICATION_ID = 'lockDynamicReportTemplate';

export const useLockDynamicReportTemplate = (): UseLockDynamicReportTemplate => {
  const { fetching, execute } = useApiMutation({
    mutation,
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
