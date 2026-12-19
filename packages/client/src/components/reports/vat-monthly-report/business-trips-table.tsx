import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { BusinessTripsTable_report$key } from '../../../relay/__generated__/BusinessTripsTable_report.graphql.js';
import { ChargesSection, type ChargesSectionProps } from './charges-section.js';

const businessTripsTableFragment = graphql`
  fragment BusinessTripsTable_report on VatReportResult {
    businessTrips {
      id
      ...ChargeRowsTable_charges
    }
  }
`;

/** Charges of the month that belong to a business trip. */
export const BusinessTripsTable = ({
  data,
  ...props
}: ChargesSectionProps & { data: BusinessTripsTable_report$key }): ReactElement => {
  const { businessTrips } = useFragment(businessTripsTableFragment, data);
  return (
    <ChargesSection
      title="Business Trips"
      charges={businessTrips}
      count={businessTrips.length}
      {...props}
    />
  );
};
