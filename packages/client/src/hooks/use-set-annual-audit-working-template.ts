import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetAnnualAuditWorkingTemplateMutation } from '../relay/__generated__/UseSetAnnualAuditWorkingTemplateMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { fileStepStatus } from './file-step-status.js';
import { useApiMutation } from './use-api-mutation.js';
import { reportTypeLabel } from './use-set-annual-audit-step09-status.js';

const mutation: MutationNode<UseSetAnnualAuditWorkingTemplateMutation> = graphql`
  mutation UseSetAnnualAuditWorkingTemplateMutation($input: SetAnnualAuditWorkingTemplateInput!) {
    setAnnualAuditWorkingTemplate(input: $input) {
      id
      ownerId
      year
      stepId
      status
      notes
      evidence
      updatedAt
      completedAt
    }
  }
`;

type UseSetAnnualAuditWorkingTemplate = {
  fetching: boolean;
  setWorkingTemplate: (
    variables: UseSetAnnualAuditWorkingTemplateMutation['variables'],
  ) => Promise<
    UseSetAnnualAuditWorkingTemplateMutation['response']['setAnnualAuditWorkingTemplate'] | void
  >;
};

const NOTIFICATION_ID = 'setAnnualAuditWorkingTemplate';

export const useSetAnnualAuditWorkingTemplate = (): UseSetAnnualAuditWorkingTemplate => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: ({ input }) =>
      `${NOTIFICATION_ID}-${input.ownerId}-${input.year}-${input.reportType ?? 'ALL'}`,
    loadingMessage: t('Saving working template...'),
    errorMessage: t('Error saving working dynamic report template'),
    select: data => data.setAnnualAuditWorkingTemplate,
    updater: ({ input }) => fileStepStatus('setAnnualAuditWorkingTemplate', input),
    successToast: (_result, { input }) => ({
      title: t('Working template updated'),
      description: input.templateName
        ? t('{reportType}: "{templateName}"', {
            reportType: reportTypeLabel(input.reportType),
            templateName: input.templateName,
          })
        : t("{reportType}: back to last year's template", {
            reportType: reportTypeLabel(input.reportType),
          }),
    }),
    // This flow keeps sonner's default toast lifetime rather than the app-wide long-lived one.
    errorToast: { duration: undefined, closeButton: undefined },
  });

  return { fetching, setWorkingTemplate: execute };
};
