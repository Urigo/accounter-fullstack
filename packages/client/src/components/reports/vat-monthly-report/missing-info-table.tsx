import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { MissingInfoTable_report$key } from '../../../relay/__generated__/MissingInfoTable_report.graphql.js';
import { ChargesSection, type ChargesSectionProps } from './charges-section.js';

const missingInfoTableFragment = graphql`
  fragment MissingInfoTable_report on VatReportResult {
    missingInfo {
      id
      ...ChargeRowsTable_charges
    }
  }
`;

/** Charges of the month that fail validation, or hold a VAT document that is incomplete. */
export const MissingInfoTable = ({
  data,
  ...props
}: ChargesSectionProps & { data: MissingInfoTable_report$key }): ReactElement => {
  const { missingInfo } = useFragment(missingInfoTableFragment, data);
  return (
    <ChargesSection
      title="Missing Info"
      charges={missingInfo}
      count={missingInfo.length}
      showExport
      {...props}
    />
  );
};
