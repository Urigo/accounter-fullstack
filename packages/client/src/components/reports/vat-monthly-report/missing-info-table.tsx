import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { MissingInfoTable_report$key } from '../../../relay/__generated__/MissingInfoTable_report.graphql.js';
import { ChargesList, ReportSection, type ChargesSectionProps } from './charges-section.js';

const missingInfoTableFragment = graphql`
  fragment MissingInfoTable_report on VatReportResult {
    missingInfo {
      id
      ...ChargeRowsTable_charges
    }
  }
`;

/**
 * The charges to fix before the month can be filed: they fail validation, or hold a VAT document
 * the report could not compute. First on the page, and open, since filing waits for them.
 */
export const MissingInfoTable = ({
  data,
  ...props
}: ChargesSectionProps & { data: MissingInfoTable_report$key }): ReactElement => {
  const { missingInfo } = useFragment(missingInfoTableFragment, data);
  return (
    <ReportSection
      id="to-fix-before-filing"
      title={t('To fix before filing')}
      description={t(
        'Charges of the month with missing information, or with a VAT document the report could not compute. The cells to fill are marked in each row.',
      )}
      count={missingInfo.length}
      tone="warning"
      defaultOpen={missingInfo.length > 0}
    >
      {() => <ChargesList charges={missingInfo} showExport {...props} />}
    </ReportSection>
  );
};
