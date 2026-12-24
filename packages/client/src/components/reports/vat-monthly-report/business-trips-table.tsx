import { useCallback, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { BusinessTripsTableQuery } from '../../../relay/__generated__/BusinessTripsTableQuery.graphql.js';
import type { VatReportFilter } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import type { ChargesSectionProps } from './charges-section.js';
import { LazyChargesSection } from './lazy-charges-section.js';
import { vatReportVariables } from './utils.js';

const businessTripsTableQuery = graphql`
  query BusinessTripsTableQuery($filters: VatReportFilter!) {
    vatReport(filters: $filters) {
      businessTrips {
        id
        ...ChargeRowsTable_charges
      }
    }
  }
`;

/** Charges of the month that belong to a business trip, fetched when the section opens. */
export const BusinessTripsTable = ({
  filter,
  ...props
}: ChargesSectionProps & { filter: VatReportFilter }): ReactElement => {
  const selectCharges = useCallback(
    (data: BusinessTripsTableQuery['response']) => data.vatReport.businessTrips,
    [],
  );
  return (
    <LazyChargesSection<BusinessTripsTableQuery>
      title={t('Business trips')}
      description={t(
        'Charges of the month attached to a business trip. Their VAT is reported through the trip.',
      )}
      query={businessTripsTableQuery}
      variables={vatReportVariables(filter)}
      selectCharges={selectCharges}
      {...props}
    />
  );
};
