import { graphql } from 'react-relay';
import { AnnualAuditReportType } from '../gql/schema-types.js';
import { t } from '../i18n/index.js';
import type { UseSetAnnualAuditStep09StatusMutation } from '../relay/__generated__/UseSetAnnualAuditStep09StatusMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { fileStepStatus } from './file-step-status.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetAnnualAuditStep09StatusMutation> = graphql`
  mutation UseSetAnnualAuditStep09StatusMutation($input: SetAnnualAuditStep09StatusInput!) {
    setAnnualAuditStep09Status(input: $input) {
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

type UseSetAnnualAuditStep09Status = {
  fetching: boolean;
  setStep09Status: (
    variables: UseSetAnnualAuditStep09StatusMutation['variables'],
  ) => Promise<
    UseSetAnnualAuditStep09StatusMutation['response']['setAnnualAuditStep09Status'] | void
  >;
};

const NOTIFICATION_ID = 'setAnnualAuditStep09Status';

/** Human label of an annual audit report slot; omitted = both reports. */
export function reportTypeLabel(reportType?: AnnualAuditReportType | null): string {
  switch (reportType) {
    case AnnualAuditReportType.BalanceSheet:
      return t('Balance Sheet');
    case AnnualAuditReportType.ProfitAndLoss:
      return t('Profit and Loss');
    default:
      return t('Balance Sheet and Profit and Loss');
  }
}

export const useSetAnnualAuditStep09Status = (): UseSetAnnualAuditStep09Status => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: ({ input }) =>
      `${NOTIFICATION_ID}-${input.ownerId}-${input.year}-${input.reportType ?? 'ALL'}`,
    loadingMessage: t('Locking template...'),
    errorMessage: t('Error saving final dynamic report template selection'),
    select: data => data.setAnnualAuditStep09Status,
    updater: ({ input }) => fileStepStatus('setAnnualAuditStep09Status', input),
    successToast: (_result, { input }) => ({
      title: t('Template locked'),
      description: t('"{templateName}" locked as the final {reportType} template', {
        templateName: input.templateName,
        reportType: reportTypeLabel(input.reportType),
      }),
    }),
    // This flow keeps sonner's default toast lifetime rather than the app-wide long-lived one.
    errorToast: { duration: undefined, closeButton: undefined },
  });

  return { fetching, setStep09Status: execute };
};
