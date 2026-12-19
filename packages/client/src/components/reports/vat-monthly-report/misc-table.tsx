import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { MiscTable_report$key } from '../../../relay/__generated__/MiscTable_report.graphql.js';
import { ChargesSection, type ChargesSectionProps } from './charges-section.js';

const miscTableFragment = graphql`
  fragment MiscTable_report on VatReportResult {
    differentMonthDoc {
      id
      ...ChargeRowsTable_charges
    }
  }
`;

/** Valid charges of the month that gave no income or expense record. */
export const MiscTable = ({
  data,
  ...props
}: ChargesSectionProps & { data: MiscTable_report$key }): ReactElement => {
  const { differentMonthDoc } = useFragment(miscTableFragment, data);
  return (
    <ChargesSection
      title="Misc Charges (which are not on the above tables)"
      charges={differentMonthDoc}
      count={differentMonthDoc.length}
      {...props}
    />
  );
};
