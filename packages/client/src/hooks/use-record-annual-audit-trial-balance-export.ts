import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseRecordAnnualAuditTrialBalanceExportMutation } from '../relay/__generated__/UseRecordAnnualAuditTrialBalanceExportMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation, type UseApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseRecordAnnualAuditTrialBalanceExportMutation> = graphql`
  mutation UseRecordAnnualAuditTrialBalanceExportMutation(
    $input: RecordAnnualAuditTrialBalanceExportInput!
  ) {
    recordAnnualAuditTrialBalanceExport(input: $input) {
      id
      evidence
    }
  }
`;

type UseRecordAnnualAuditTrialBalanceExport = {
  fetching: boolean;
  recordExport: UseApiMutation<
    UseRecordAnnualAuditTrialBalanceExportMutation['variables'],
    UseRecordAnnualAuditTrialBalanceExportMutation['response']['recordAnnualAuditTrialBalanceExport']
  >['execute'];
};

const NOTIFICATION_ID = 'recordAnnualAuditTrialBalanceExport';

/** Keeps the date the year-end trial balance was last exported, for the annual audit's step 10. */
export const useRecordAnnualAuditTrialBalanceExport =
  (): UseRecordAnnualAuditTrialBalanceExport => {
    const { fetching, execute } = useApiMutation({
      mutation,
      notificationId: ({ input }) => `${NOTIFICATION_ID}-${input.ownerId}-${input.year}`,
      loadingMessage: t('Saving the export date...'),
      errorMessage: t(
        'The file was downloaded, but its export date was not saved in the annual audit',
      ),
      select: data => data.recordAnnualAuditTrialBalanceExport,
      successToast: { title: t('Export date saved in the annual audit') },
      // Sonner's default lifetime, as in the rest of the annual audit: the file itself is there.
      errorToast: { duration: undefined, closeButton: undefined },
    });

    return { fetching, recordExport: execute };
  };
