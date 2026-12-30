import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUnlockDynamicReportTemplateMutation } from '../relay/__generated__/UseUnlockDynamicReportTemplateMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUnlockDynamicReportTemplateMutation> = graphql`
  mutation UseUnlockDynamicReportTemplateMutation($name: String!) {
    unlockDynamicReportTemplate(name: $name) {
      id
      name
      isLocked
      updated
    }
  }
`;

type UseUnlockDynamicReportTemplate = {
  fetching: boolean;
  unlockDynamicReportTemplate: (
    variables: UseUnlockDynamicReportTemplateMutation['variables'],
  ) => Promise<
    UseUnlockDynamicReportTemplateMutation['response']['unlockDynamicReportTemplate'] | void
  >;
};

const NOTIFICATION_ID = 'unlockDynamicReportTemplate';

export const useUnlockDynamicReportTemplate = (): UseUnlockDynamicReportTemplate => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.name}`,
    loadingMessage: t('Unlocking report template...'),
    errorMessage: variables =>
      t('Error unlocking report template "{name}"', { name: variables.name }),
    select: data => data.unlockDynamicReportTemplate,
    successToast: template => ({
      title: t('Unlocked'),
      description: t('Report template "{name}" is now unlocked', { name: template.name }),
    }),
  });

  return { fetching, unlockDynamicReportTemplate: execute };
};
